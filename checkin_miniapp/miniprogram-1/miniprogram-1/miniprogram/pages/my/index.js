// pages/my/my.js
Page({
  data: {
    // 用户信息
    userName: '加载中...',
    userLevel: 0,
    userSlogan: '',
    avatarUrl: '',
    
    // 统计数据
    totalGroups: 0,
    totalCheckins: 0,
    totalEnergy: 0,
    
    // 我的小组
    myGroups: [],
    currentGroupId: '',
    currentGroup: {
      name: '',
      todayCheckin: 0,
      memberCount: 0,
      progressPercent: 0,
      statusText: '进行中'
    },
    showGroupPicker: false,

    badges: [],
    
    // 小树图鉴（从后端获取）
    unlockedTrees: []
  },

  onLoad() {
    // 注册事件监听：其他页面修改了小组数据时自动刷新
    const app = getApp()
    this._onGroupDataChanged = (payload) => {
      // 我的页面显示所有小组，所以任何 groupId 变化都要刷新
      this.refreshData()
    }
    app.on('groupDataChanged', this._onGroupDataChanged)

    // 注册事件监听：修改昵称/头像后刷新我的页面
    this._onUserDataChanged = () => {
      this.refreshData()
    }
    app.on('userDataChanged', this._onUserDataChanged)

    this.initPage()
  },

  onShow() {
    this.refreshData()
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

  async initPage() {
    wx.showLoading({ title: '加载中...' })
    await this.loadUserStats()
    await this.loadMyGroups()
    wx.hideLoading()
  },

  refreshData() {
    this.loadUserStats()
    this.loadMyGroups()
  },

  // 获取用户统计数据
  async loadUserStats() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getUserStats',
        data: {}
      })

      if (res.result && res.result.success) {
        const stats = res.result
        this.setData({
          userName: stats.userName || '习惯达人',
          nickname: stats.userName || '习惯达人',
          userLevel: stats.userLevel || 1,
          userSlogan: stats.userSlogan || '坚持打卡，养成好习惯',
          avatarUrl: stats.avatarUrl || '',
          streakDays: stats.maxContinuousDays || 0,
          totalGroups: stats.totalGroups || 0,
          totalCheckins: stats.totalCheckins || 0,
          totalEnergy: stats.totalEnergy || 0,
          badges: stats.badges || [],
          unlockedTrees: (stats.unlockedTrees || []).map((tree) => ({
            icon: tree.icon || '🌳',
            name: tree.name,
            unlocked: tree.unlocked,
            unlockEnergy: tree.unlockEnergy
          }))
        })
      } else {
        console.error('获取用户统计失败', res.result?.message)
      }
    } catch (err) {
      console.error('调用 getUserStats 失败', err)
    }
  },

  // 获取我的小组列表
  async loadMyGroups() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMyGroups',
        data: {}
      })

      if (res.result && res.result.success) {
        const groups = res.result.groups || []
        const storedId = wx.getStorageSync('currentGroupId') || ''
        let currentId = storedId

        const myGroups = groups.map((item) => ({
          id: item.id || item.groupId,
          name: item.name,
          icon: item.icon || '🌳',
          bgColor: item.bgColor || '#E8F5E9',
          todayCheckin: item.todayCheckin || 0,
          memberCount: item.memberCount || 0,
          status: item.status || 'hot',
          statusText: item.statusText || '🔥 进行中',
          progressPercent: item.memberCount > 0 ? Math.floor((item.todayCheckin / item.memberCount) * 100) : 0
        }))

        if (!currentId && myGroups.length > 0) {
          currentId = myGroups[0].id
          wx.setStorageSync('currentGroupId', currentId)
        }

        const exists = myGroups.some((g) => g.id === currentId)
        if (!exists && myGroups.length > 0) {
          currentId = myGroups[0].id
          wx.setStorageSync('currentGroupId', currentId)
        }

        const myGroupsWithCurrent = myGroups.map((g) => ({
          ...g,
          isCurrent: g.id === currentId
        }))
        const currentGroup = myGroupsWithCurrent.find((g) => g.isCurrent) || myGroupsWithCurrent[0] || this.data.currentGroup

        this.setData({
          myGroups: myGroupsWithCurrent,
          currentGroupId: currentId,
          currentGroup
        })
      } else {
        console.error('获取我的小组失败', res.result?.message)
      }
    } catch (err) {
      console.error('调用 getMyGroups 失败', err)
    }
  },

  // 编辑头像
  onEditAvatar() {
    wx.showToast({ title: '功能开发中', icon: 'none' })
  },

  // 跳转到惩罚测试页
  onGoTestPunishment() {
    wx.navigateTo({ url: '/pages/test-punishment/test-punishment' })
  },

  // 编辑资料
  onEditProfile() {
    wx.navigateTo({
      url: '/pages/edit-profile/index'
    })
  },

  // 点击统计卡片
  onTapStat(e) {
    const type = e.currentTarget.dataset.type
    if (type === 'groups') {
      this.onViewAllGroups()
    } else {
      wx.showToast({ title: '功能开发中', icon: 'none' })
    }
  },

  // 查看全部小组
  onViewAllGroups() {
    wx.navigateTo({
      url: '/pages/groups/groups'
    })
  },

  // 创建小组
  onCreateGroup() {
    wx.navigateTo({
      url: '/pages/create-group/index'
    })
  },

  onOpenGroupPicker() {
    const { myGroups } = this.data
    if (myGroups.length === 0) {
      wx.showToast({ title: '你还没有加入任何小组', icon: 'none' })
      return
    }
    if (myGroups.length === 1) {
      wx.showToast({ title: '当前仅有一个小组', icon: 'none' })
      return
    }
    this.setData({ showGroupPicker: true })
  },

  onCloseGroupPicker() {
    this.setData({ showGroupPicker: false })
  },

  onSelectGroup(e) {
    const groupId = e.currentTarget.dataset.id
    if (!groupId || groupId === this.data.currentGroupId) {
      this.setData({ showGroupPicker: false })
      return
    }

    const selected = this.data.myGroups.find((g) => g.id === groupId)
    if (!selected) return

    wx.setStorageSync('currentGroupId', groupId)
    const myGroups = this.data.myGroups.map((g) => ({
      ...g,
      isCurrent: g.id === groupId
    }))

    this.setData({
      myGroups,
      currentGroupId: groupId,
      currentGroup: selected,
      showGroupPicker: false
    })
    wx.showToast({ title: '已切换小组', icon: 'success' })
  },

  // 查看全部树图鉴
  onViewAllTrees() {
    wx.showModal({
      title: '小树图鉴',
      content: '通过坚持打卡解锁更多树种',
      showCancel: false
    })
  },

  // 账号管理
  onAccountSetting() {
    wx.showToast({ title: '功能开发中', icon: 'none' })
  },

  // 通知设置
  onNotificationSetting() {
    wx.showToast({ title: '功能开发中', icon: 'none' })
  },

  // 帮助反馈
  onHelp() {
    wx.showModal({
      title: '帮助反馈',
      content: '如有问题或建议，请联系开发者',
      showCancel: false
    })
  },

  // 关于我们
  onAbout() {
    wx.showModal({
      title: '习惯共振器',
      content: '一群人，一棵树。同呼吸，共成长。\n\n让坚持变得有趣，让习惯自然生长。\n版本 1.0.0',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  // 退出登录
  onLogout() {
    wx.showModal({
      title: '提示',
      content: '确定要退出登录吗？',
      success: (res) => {
        if (res.confirm) {
          wx.clearStorageSync()
          wx.reLaunch({ url: '/pages/login/login' })
        }
      }
    })
  }
})