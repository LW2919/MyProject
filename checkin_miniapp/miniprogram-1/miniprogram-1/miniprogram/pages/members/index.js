// pages/members/members.js
// 成员列表页

Page({
  data: {
    groupId: '',
    currentOpenid: '',

    // 是否组长
    isLeader: false,

    // 全部成员数据
    allMembers: [],

    // 显示的成员列表
    members: [],

    // 搜索关键词
    searchKeyword: '',

    // 筛选类型
    filterType: 'all',

    // 统计
    totalCount: 0,
    leaderCount: 0,
    trialCount: 0,

    // 筛选选项
    filterOptions: [
      { key: 'all', label: '全部' },
      { key: 'leader', label: '组长' },
      { key: 'trial', label: '考察期' },
      { key: 'member', label: '正式成员' }
    ],

    loading: true
  },

  onLoad(options) {
    if (options.groupId) {
      this.setData({ groupId: options.groupId })
      this.initPage()
    }
  },

  onShow() {
    // 每次进入页面都刷新成员列表（特别是在加入/退出成员后）
    if (this.data.groupId) {
      this.refresh()
    }
  },

  onUnload() {
    // 页面卸载时清理事件监听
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

  async refresh() {
    wx.showLoading({ title: '加载中...' })
    await Promise.all([
      this.loadMembers(),
      this.getCurrentUserOpenid()
    ])
    wx.hideLoading()
  },

  async initPage() {
    // 注册事件监听：成员变动/小组数据变动时自动刷新
    const app = getApp()
    this._onGroupDataChanged = (payload) => {
      if (!payload || !payload.groupId || payload.groupId === this.data.groupId) {
        this.refresh()
      }
    }
    app.on('groupDataChanged', this._onGroupDataChanged)

    // 注册事件监听：修改昵称/头像后刷新成员列表
    this._onUserDataChanged = () => {
      this.refresh()
    }
    app.on('userDataChanged', this._onUserDataChanged)

    wx.showLoading({ title: '加载中...' })
    await this.loadMembers()
    await this.getCurrentUserOpenid()
    wx.hideLoading()
    this.setData({ loading: false })
  },

  // 获取当前用户的 openid
  async getCurrentUserOpenid() {
    try {
      const res = await wx.cloud.callFunction({ name: 'getUserInfo' })
      if (res.result && res.result.success) {
        this.setData({ currentOpenid: res.result.openid })
        this.checkLeaderStatus()
      }
    } catch (err) {
      console.error('获取用户信息失败', err)
    }
  },

  // 加载成员列表
  async loadMembers() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMembers',
        data: { groupId: this.data.groupId }
      })

      if (res.result && res.result.success) {
        const members = res.result.members || []
        
        const allMembers = members.map((item, index) => ({
          id: index + 1,
          openid: item.openid,
          nickname: item.nickName || '新用户',
          avatar: item.avatar || (item.nickName ? item.nickName.charAt(0) : '👤'),
          streak: item.continuousDays || 0,
          role: this.getRoleDisplayName(item.role, item.status)
        }))
        
        const leaderCount = allMembers.filter(m => m.role === '组长').length
        const trialCount = allMembers.filter(m => m.role === '考察期').length
        
        this.setData({
          allMembers,
          totalCount: allMembers.length,
          leaderCount,
          trialCount
        })
        
        this.applyFilter()
        this.checkLeaderStatus(allMembers)
      }
    } catch (err) {
      console.error('加载成员列表失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
  },

  // 获取角色显示名称
  getRoleDisplayName(role, status) {
    if (role === 'leader') return '组长'
    if (status === 'probation') return '考察期'
    return '成员'
  },

  // 检查当前用户是否是组长
  checkLeaderStatus(members) {
    const { currentOpenid, allMembers } = this.data
    const memberList = members || allMembers
    if (!currentOpenid || memberList.length === 0) return
    
    const currentMember = memberList.find(m => m.openid === currentOpenid)
    const isLeader = currentMember && currentMember.role === '组长'
    this.setData({ isLeader })
  },

  /**
   * 导航栏
   */
  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  /**
   * 搜索输入
   */
  onSearchInput(e) {
    this.setData({ searchKeyword: e.detail.value })
    this.applyFilter()
  },

  onSearchClear() {
    this.setData({ searchKeyword: '' })
    this.applyFilter()
  },

  /**
   * 筛选切换
   */
  onFilterChange(e) {
    const type = e.currentTarget.dataset.type
    this.setData({ filterType: type })
    this.applyFilter()
  },

  /**
   * 应用搜索和筛选
   */
  applyFilter() {
    const { allMembers, searchKeyword, filterType } = this.data
    let list = [...allMembers]

    if (searchKeyword.trim()) {
      const keyword = searchKeyword.trim().toLowerCase()
      list = list.filter(m => m.nickname.toLowerCase().includes(keyword))
    }

    switch (filterType) {
      case 'leader':
        list = list.filter(m => m.role === '组长')
        break
      case 'trial':
        list = list.filter(m => m.role === '考察期')
        break
      case 'member':
        list = list.filter(m => m.role === '成员')
        break
    }

    this.setData({ members: list })
  },

  /**
   * 点击成员
   */
  onMemberTap(e) {
    const memberId = e.currentTarget.dataset.id
    const member = this.data.allMembers.find(m => m.id === memberId)
    if (!member) return

    if (member.openid === this.data.currentOpenid) {
      wx.showToast({ title: '不能对自己操作', icon: 'none' })
      return
    }

    const isLeader = this.data.isLeader
    const itemList = isLeader
      ? ['查看详情', '点赞鼓励', '提醒打卡', '移除成员', '转让组长']
      : ['查看详情', '点赞鼓励', '提醒打卡']

    wx.showActionSheet({
      itemList,
      success: (res) => {
        switch (res.tapIndex) {
          case 0:
            this.onViewDetail(member)
            break
          case 1:
            this.onPraise(member)
            break
          case 2:
            this.onRemind(member)
            break
          case 3:
            if (isLeader) this.onRemoveMember(member)
            break
          case 4:
            if (isLeader) this.onTransferLeader(member)
            break
        }
      }
    })
  },

  /**
   * 查看详情
   */
  onViewDetail(member) {
    wx.navigateTo({
      url: `/pages/member-detail/index?memberId=${member.id}&groupId=${this.data.groupId}&openid=${member.openid}`
    })
  },

  /**
   * 点赞鼓励
   */
  async onPraise(member) {
    try {
      const res = await wx.cloud.callFunction({
        name: 'praiseMember',
        data: { groupId: this.data.groupId, memberOpenid: member.openid }
      })
      if (res.result?.success) {
        wx.showToast({ title: `已给 ${member.nickname} 点赞 🎉`, icon: 'success' })
      } else {
        wx.showToast({ title: res.result?.message || '点赞失败', icon: 'none' })
      }
    } catch (err) {
      wx.showToast({ title: '点赞失败', icon: 'none' })
    }
  },

  /**
   * 提醒打卡
   */
  async onRemind(member) {
    // TODO: 调用提醒云函数
    wx.showToast({ title: `已提醒 ${member.nickname} 打卡`, icon: 'success' })
  },

  /**
   * 移除成员（组长操作）
   */
  onRemoveMember(member) {
    wx.showModal({
      title: '确认移除',
      content: `确定要将「${member.nickname}」移出小组吗？`,
      confirmText: '确认移除',
      confirmColor: '#ef4444',
      success: async (res) => {
        if (res.confirm) {
          try {
            const removeRes = await wx.cloud.callFunction({
              name: 'removeMember',
              data: { groupId: this.data.groupId, memberOpenid: member.openid }
            })
            if (removeRes.result?.success) {
              wx.showToast({ title: `已移出 ${member.nickname}`, icon: 'success' })
              // 清理缓存 + 通知其他页面刷新
              getApp().clearGroupCache(this.data.groupId)
              getApp().emit('groupDataChanged', { groupId: this.data.groupId, source: 'removeMember' })
              await this.loadMembers()
            } else {
              wx.showToast({ title: removeRes.result?.message || '移除失败', icon: 'none' })
            }
          } catch (err) {
            wx.showToast({ title: '移除失败', icon: 'none' })
          }
        }
      }
    })
  },

  /**
   * 转让组长
   */
  onTransferLeader(member) {
    wx.showModal({
      title: '转让组长',
      content: `确定要将组长身份转让给「${member.nickname}」吗？`,
      confirmText: '确认转让',
      confirmColor: '#6366f1',
      success: async (res) => {
        if (res.confirm) {
          try {
            const transferRes = await wx.cloud.callFunction({
              name: 'transferLeader',
              data: { groupId: this.data.groupId, newLeaderOpenid: member.openid }
            })
            if (transferRes.result?.success) {
              wx.showToast({ title: '已转让组长', icon: 'success' })
              getApp().clearGroupCache(this.data.groupId)
              getApp().emit('groupDataChanged', { groupId: this.data.groupId, source: 'transferLeader' })
              await this.loadMembers()
              await this.getCurrentUserOpenid()
            } else {
              wx.showToast({ title: transferRes.result?.message || '转让失败', icon: 'none' })
            }
          } catch (err) {
            wx.showToast({ title: '转让失败', icon: 'none' })
          }
        }
      }
    })
  },

  /**
   * 下拉刷新
   */
  onPullDownRefresh() {
    this.loadMembers().then(() => {
      wx.stopPullDownRefresh()
    })
  }
})