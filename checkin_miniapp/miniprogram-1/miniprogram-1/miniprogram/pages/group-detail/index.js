const fmt = require('../../utils/format.js')
const treeHelper = require('../../utils/treeHelper.js')

Page({
  data: {
    groupId: '',
    groupInfo: {
      name: '加载中...',
      icon: '🌳',
      treeStatus: '加载中',
      memberCount: 0,
      maxMembers: 8,
      joinType: '公开',
      days: 0,
      punishment: '加载中',
      witherThreshold: 80
    },
    memberList: [],
    rules: [],
    rulesExpanded: false,
    isLeader: false,
    hasPendingReview: false,
    pendingCount: 0,
    loading: true
  },

  onLoad(options) {
    if (options.groupId) {
      this.setData({ groupId: options.groupId })
      this.initPage()
    }
  },

  onShow() {
    // 每次进入页面都先从 currentGroup 同步基础形态/能量字段
    this.syncFromCurrentGroupStorage()
    // 然后触发云函数重新拉取最新数据（会写回 currentGroup）
    if (this.data.groupId) {
      this.refresh()
    }
  },

  /**
   * 从 wx.getStorageSync('currentGroup') 读取最新树木相关字段，保证与首页/图鉴一致
   */
  syncFromCurrentGroupStorage() {
    try {
      const stored = getApp().readCurrentGroup()
      if (!stored) return
      const species = stored.currentSpecies || stored.currentTreeType || 'oak'
      const energy = Number(stored.currentEnergy || 0)
      const stage = treeHelper.getStageByEnergy(energy)
      const patch = {
        'groupInfo.treeName': `${treeHelper.getSpeciesName(species)}·${stage.name}`,
        'groupInfo.treeStatus': stage.name,
        'groupInfo.treeImage': treeHelper.getTreeImagePath(species, stage.code),
        'groupInfo.treeLevel': stage.code,
        'groupInfo.totalEnergy': energy,
        'groupInfo.energyPercent': Math.min(100, Math.round((energy / 2400) * 100))
      }
      if (stored.name) patch['groupInfo.name'] = stored.name
      if (stored.memberCount != null) patch['groupInfo.memberCount'] = stored.memberCount
      if (stored.totalMembers != null) patch['groupInfo.maxMembers'] = stored.totalMembers
      this.setData(patch)
    } catch (err) {
      console.error('group-detail syncFromCurrentGroupStorage 失败', err)
    }
  },

  // 页面卸载时清理事件监听，防止内存泄漏
  onUnload() {
    const app = getApp()
    if (this._onGroupDataChanged) {
      app.off('groupDataChanged', this._onGroupDataChanged)
      this._onGroupDataChanged = null
    }
    if (this._onUserDataChanged) {
      app.off('userDataChanged', this._onUserDataChanged)
      this._onUserDataChanged = null
    }
  },

  // 页面隐藏时也可以停止监听（可选，保持简洁起见也可以不做）
  async refresh() {
    if (!this.data.groupId) return
    wx.showLoading({ title: '加载中...' })
    await Promise.all([
      this.loadGroupInfo(),
      this.loadMembers()
    ])
    wx.hideLoading()
  },

  async initPage() {
    // 注册事件监听：其他页面修改了小组数据时自动刷新
    const app = getApp()
    this._onGroupDataChanged = (payload) => {
      if (!payload || !payload.groupId || payload.groupId === this.data.groupId) {
        this.refresh()
      }
    }
    app.on('groupDataChanged', this._onGroupDataChanged)

    // 注册事件监听：修改昵称/头像后刷新成员列表
    this._onUserDataChanged = (payload) => {
      // 昵称变更会影响成员列表，重新从云端拉取
      this.refresh()
    }
    app.on('userDataChanged', this._onUserDataChanged)

    wx.showLoading({ title: '加载中...' })
    await Promise.all([
      this.loadGroupInfo(),
      this.loadMembers()
    ])
    wx.hideLoading()
    this.setData({ loading: false })
  },

  async loadGroupInfo() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: { groupId: this.data.groupId }
      })

      if (res.result?.success) {
        const info = res.result
        const punish = fmt.getPunishLabel(info.punishMode)

        // ====== 统一字段归一化 + treeHelper 统一计算 ======
        const species = info.currentSpecies || info.currentTreeType || 'oak'
        const energy = treeHelper.getGroupCurrentEnergy(info)
        const lifetimeEnergy = Number(info.lifetimeEnergy || info.totalEnergy || energy)
        const consecutiveFullDays = Number(info.consecutiveFullDays || info.userContinuousDays || 0)
        const memberCount = Number(info.memberCount || 0)
        const checkedCount = Number(info.todayCheckedInCount || 0)
        const stage = treeHelper.getStageByEnergy(energy)

        // 写入统一存储 currentGroup，让首页/图鉴页下次 onShow 时能读到同一份数据
        getApp().saveCurrentGroup({
          groupId: this.data.groupId,
          name: info.groupName,
          currentEnergy: energy,
          lifetimeEnergy: lifetimeEnergy,
          currentSpecies: species,
          memberCount: memberCount,
          totalMembers: info.maxMembers || memberCount || 8,
          checkedCount: checkedCount,
          consecutiveFullDays: consecutiveFullDays,
          unlockedSpecies: info.unlockedSpecies || [{ species: 'oak', name: '橡树', finalStage: 'mature', finalEnergy: 0, unlockDate: new Date().toISOString() }],
          treeLevel: info.treeLevel,
          isPublic: info.isPublic,
          isLeader: info.isLeader === true || info.role === 'leader',
          punishMode: info.punishMode
        })
        // 同时写回全局缓存
        getApp().setGroupCache(this.data.groupId, info)

        this.setData({
          isLeader: info.isLeader,
          'groupInfo.name': info.groupName,
          'groupInfo.treeImage': treeHelper.getTreeImagePath(species, stage.code),
          'groupInfo.treeName': `${treeHelper.getSpeciesName(species)}·${stage.name}`,
          'groupInfo.treeStatus': stage.name,
          'groupInfo.memberCount': memberCount,
          'groupInfo.maxMembers': info.maxMembers || 8,
          'groupInfo.days': fmt.calcGroupDays(info.createdAt),
          'groupInfo.joinType': info.isPublic ? '公开' : '仅邀请',
          'groupInfo.punishment': punish.text,
          'groupInfo.witherThreshold': info.witherThreshold || 80,
          'groupInfo.treeLevel': stage.code,
          'groupInfo.totalEnergy': energy,
          'groupInfo.energyPercent': Math.min(100, Math.round((energy / 2400) * 100))
        })

        this.loadGroupRules()
        if (info.isLeader) {
          this.loadPendingReviews()
        }
      }
    } catch (err) {
      console.error('加载小组信息失败', err)
    }
  },

  async loadPendingReviews() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getPendingReviews',
        data: { groupId: this.data.groupId }
      })
      if (res.result?.success) {
        const count = (res.result.data?.applications || []).length
        this.setData({
          hasPendingReview: count > 0,
          pendingCount: count
        })
      }
    } catch (err) {
      console.error('加载待审核失败', err)
    }
  },

  async loadMembers() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMembers',
        data: { groupId: this.data.groupId }
      })

      if (res.result?.success) {
        const members = res.result.members || []
        const memberList = members.map((item, index) => ({
          id: index + 1,
          nickname: item.nickName || '新用户',
          avatar: item.avatar || '👤',
          streak: item.continuousDays || 0,
          role: item.role === 'leader' ? '组长' : '成员',
          openid: item.openid
        }))
        this.setData({ memberList, 'groupInfo.memberCount': memberList.length })
      }
    } catch (err) {
      console.error('加载成员列表失败', err)
    }
  },

  loadGroupRules() {
    const { groupInfo } = this.data
    const rules = []
    const punish = groupInfo.punishment || ''

    if (punish.includes('大冒险')) {
      rules.push('缺勤惩罚：触发大冒险轮盘，24小时内完成')
    } else if (punish.includes('公益') || punish.includes('捐款')) {
      rules.push('缺勤惩罚：向公益平台捐款，上传截图审核')
    } else {
      rules.push('缺勤惩罚：温和提醒，扣除小组能量')
    }

    rules.push('连续3天未打卡：自动移出小组')
    rules.push('新人考察期：连续3天打卡转正')
    rules.push(`枯萎阈值：连续7天打卡率低于${groupInfo.witherThreshold}%，树木枯萎`)

    this.setData({ rules })
  },

  onBack() {
    wx.navigateBack()
  },

  onMore() {
    if (!this.data.isLeader) return
    wx.showActionSheet({
      itemList: ['编辑小组信息', '转让组长', '解散小组'],
      success: (res) => {
        if (res.tapIndex === 0) this.onEditGroup()
        else if (res.tapIndex === 1) this.onTransferLeader()
        else if (res.tapIndex === 2) this.onDismissGroup()
      }
    })
  },

  onEditGroup() {
    wx.navigateTo({
      url: `/pages/group-setting/index?groupId=${this.data.groupId}`
    })
  },

  onTransferLeader() {
    wx.navigateTo({
      url: `/pages/members/index?groupId=${this.data.groupId}`
    })
  },

  onDismissGroup() {
    wx.showModal({
      title: '确认解散',
      content: '确定要解散该小组吗？解散后所有数据将被清空',
      success: (res) => {
        if (res.confirm) {
          wx.showToast({ title: '解散功能请通过云函数部署', icon: 'none' })
        }
      }
    })
  },

  onViewAllMembers() {
    wx.navigateTo({
      url: `/pages/members/index?groupId=${this.data.groupId}`
    })
  },

  onMemberTap(e) {
    const memberId = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/members/index?groupId=${this.data.groupId}&highlight=${memberId}`
    })
  },

  onToggleRules() {
    this.setData({ rulesExpanded: !this.data.rulesExpanded })
  },

  onManageGroup() {
    wx.navigateTo({
      url: `/pages/group-setting/index?groupId=${this.data.groupId}`
    })
  },

  onReviewApply() {
    wx.navigateTo({
      url: `/pages/review/index?groupId=${this.data.groupId}`
    })
  },

  /**
   * 退出小组（非组长操作）
   */
  onLeaveGroup() {
    const { groupId, groupInfo } = this.data
    wx.showModal({
      title: '确认退出',
      titleColor: '#ef4444',
      content: `确定要退出「${groupInfo.name}」吗？退出后将不再接收该小组的打卡通知。`,
      confirmText: '确认退出',
      confirmColor: '#ef4444',
      cancelColor: '#6b7280',
      success: async (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '退出中...', mask: true })
        try {
          const result = await wx.cloud.callFunction({
            name: 'leaveGroup',
            data: { groupId }
          })
          wx.hideLoading()
          if (result.result?.success) {
            wx.showToast({ title: '已退出小组', icon: 'success' })
            // 退出后清空当前小组缓存，切换到其他小组
            getApp().clearGroupCache(groupId)
            getApp().emit('groupDataChanged', { groupId, source: 'leaveGroup' })
            // 跳转到我的页面
            setTimeout(() => {
              wx.switchTab({ url: '/pages/my/index' })
            }, 1500)
          } else {
            wx.showToast({ title: result.result?.message || '退出失败', icon: 'none' })
          }
        } catch (err) {
          wx.hideLoading()
          console.error('退出小组失败', err)
          wx.showToast({ title: '退出失败，请重试', icon: 'none' })
        }
      }
    })
  }
})
