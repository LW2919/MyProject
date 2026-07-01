const fmt = require('../../utils/format.js')
const treeHelper = require('../../utils/treeHelper.js')

Page({
  data: {
    groupId: '',
    groupData: {
      id: '',
      name: '',
      icon: '🌳',
      treeStatus: '',
      level: 0,
      energy: 0,
      maxEnergy: 800,
      memberCount: 0,
      totalMembers: 8,
      joinType: '公开',
      days: 0,
      punishment: '',
      punishmentIcon: '🎲',
      deadline: '',
      witherThreshold: 80,
      tags: [],
      description: '',
      isJoined: false,
      isApplied: false,
      isLeader: false
    },
    memberList: [],
    stats: {
      avgCheckinRate: 0,
      longestStreak: 0,
      weeklyEnergy: 0
    },
    treeImagePath: '',
    treeName: '',
    treeProgress: { percent: 0, displayText: '0/2400' },
    treeImageLoadError: false,
    loading: true
  },

  onLoad(options) {
    const groupId = options.groupId || options.id || ''
    if (!groupId) {
      wx.showToast({ title: '缺少小组信息', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    this.setData({ groupId })
    this.loadAllData()
  },

  onShow() {
    if (this.data.groupId) this.loadAllData()
  },

  async loadAllData() {
    this.setData({ loading: true })
    await Promise.all([
      this.loadGroupDetail(),
      this.loadMemberList(),
      this.loadGroupStats()
    ])
    this.setData({ loading: false })
  },

  async loadGroupDetail() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: { groupId: this.data.groupId }
      })

      if (!res.result?.success) {
        wx.showToast({ title: res.result?.message || '加载失败', icon: 'none' })
        return
      }

      const info = res.result
      const punish = fmt.getPunishLabel(info.punishMode)
      const timeDisplay = fmt.getCheckinTimeDisplay(info)
      const tags = (info.tags || []).map((t) => (String(t).startsWith('#') ? t : `#${t}`))

      // 树木信息（新版：使用 treeHelper）
      const species = info.currentSpecies || info.currentTreeType || 'oak'
      const energy = treeHelper.getGroupCurrentEnergy(info)
      const stage = treeHelper.getStageByEnergy(energy)
      const treeProgress = treeHelper.getEnergyProgress(energy)
      const treeImage = treeHelper.getTreeImagePath(species, stage.code)
      const treeName = `${treeHelper.getSpeciesName(species)}·${stage.name}`
      const treeStatus = stage.name
      const energyPercent = treeProgress.percent

      this.setData({
        groupData: {
          id: this.data.groupId,
          name: info.groupName,
          treeImage,
          treeName,
          treeStatus,
          level: info.treeLevel || 0,
          energy,
          maxEnergy: 2400,
          energyPercent,
          memberCount: info.memberCount || 0,
          totalMembers: info.maxMembers || 8,
          joinType: info.isPublic ? '公开' : '仅邀请',
          days: fmt.calcGroupDays(info.createdAt),
          punishment: punish.text,
          punishmentIcon: punish.icon,
          deadline: timeDisplay.value,
          witherThreshold: info.witherThreshold || 80,
          tags,
          description: info.description || '',
          isJoined: info.isMember,
          isApplied: false,
          isLeader: info.isLeader
        },
        treeImagePath: treeImage,
        treeName,
        treeProgress,
        treeImageLoadError: false
      })
    } catch (err) {
      console.error('加载小组详情失败', err)
    }
  },

  async loadMemberList() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMembers',
        data: { groupId: this.data.groupId }
      })

      if (res.result?.success) {
        const memberList = (res.result.members || []).map((item, index) => ({
          id: index + 1,
          openid: item.openid,
          nickname: item.nickName || '队友',
          avatar: item.avatar || '👤',
          role: item.role === 'leader' ? 'leader' : 'member',
          streak: item.continuousDays || 0
        }))
        this.setData({ memberList })
      }
    } catch (err) {
      console.error('加载成员失败', err)
    }
  },

  async loadGroupStats() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupStats',
        data: { groupId: this.data.groupId, days: 7 }
      })

      if (res.result?.success) {
        const data = res.result.data || {}
        this.setData({
          stats: {
            avgCheckinRate: data.avgCheckinRate || 0,
            longestStreak: data.longestStreak || 0,
            weeklyEnergy: data.weeklyEnergy || 0
          }
        })
      }
    } catch (err) {
      console.error('加载统计失败', err)
    }
  },

  onBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.switchTab({ url: '/pages/discover/index' })
    })
  },

  onMore() {
    wx.showToast({ title: '更多功能开发中', icon: 'none' })
  },

  onViewAllMembers() {
    wx.navigateTo({
      url: `/pages/members/index?groupId=${this.data.groupId}`
    })
  },

  onJoin() {
    const { groupData } = this.data

    if (groupData.isJoined) {
      wx.showToast({ title: '你已经是小组成员', icon: 'none' })
      return
    }

    if (groupData.isApplied) {
      wx.showToast({ title: '申请已提交，等待审核', icon: 'none' })
      return
    }

    wx.showModal({
      title: '申请加入',
      content: `申请加入【${groupData.name}】？\n惩罚模式：${groupData.punishment}`,
      success: (res) => {
        if (res.confirm) this.applyToJoin()
      }
    })
  },

  async applyToJoin() {
    wx.showLoading({ title: '提交中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'joinGroup',
        data: { groupId: this.data.groupId }
      })

      wx.hideLoading()
      const result = res.result || {}
      if (result.success) {
        if (result.message === '加入成功' || result.message === '你已在该小组中') {
          this.setData({ 'groupData.isJoined': true })
          wx.setStorageSync('currentGroupId', this.data.groupId)
          wx.showToast({ title: '加入成功', icon: 'success' })
        } else {
          this.setData({ 'groupData.isApplied': true })
          wx.showToast({ title: result.message || '申请已提交', icon: 'none' })
        }
      } else {
        wx.showToast({ title: result.message || '申请失败', icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '申请失败', icon: 'none' })
    }
  },

  onTreeImageError() {
    this.setData({ treeImageLoadError: true })
  },

  goToTreeGallery() {
    wx.navigateTo({ url: '/pages/tree-gallery/index?groupId=' + this.data.groupId })
  }
})
