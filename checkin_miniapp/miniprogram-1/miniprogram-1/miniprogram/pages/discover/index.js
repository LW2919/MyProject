const fmt = require('../../utils/format.js')

Page({
  data: {
    searchKeyword: '',
    groupList: [],
    page: 1,
    hasMore: true,
    loading: false
  },

  onLoad() {
    this.loadGroups()
  },

  onShow() {
    this.loadGroups()
  },

  onPullDownRefresh() {
    this.setData({ page: 1, hasMore: true })
    this.loadGroups().finally(() => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadGroups(true)
    }
  },

  async loadGroups(loadMore = false) {
    if (this.data.loading) return
    this.setData({ loading: true })

    const page = loadMore ? this.data.page + 1 : 1
    const keyword = (this.data.searchKeyword || '').trim()

    try {
      const res = await wx.cloud.callFunction({
        name: keyword ? 'searchGroups' : 'getPublicGroups',
        data: keyword
          ? { keyword, page, limit: 20 }
          : { page, limit: 20 }
      })

      if (res.result && res.result.success) {
        const raw = res.result.data.groups || []
        const mapped = raw.map(fmt.mapDiscoverGroup)
        this.setData({
          groupList: loadMore ? this.data.groupList.concat(mapped) : mapped,
          page,
          hasMore: res.result.data.hasMore
        })
      }
    } catch (err) {
      console.error('加载公开小组失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }

    this.setData({ loading: false })
  },

  onSearchInput(e) {
    this.setData({ searchKeyword: e.detail.value })
  },

  onSearchConfirm() {
    this.setData({ page: 1, hasMore: true })
    this.loadGroups()
  },

  onViewMore() {
    this.setData({ searchKeyword: '', page: 1 })
    this.loadGroups()
  },

  goToPreview(e) {
    const group = e.currentTarget.dataset.group
    wx.navigateTo({
      url: `/pages/preview/index?groupId=${group.groupId || group.id}`
    })
  },

  onJoinTap(e) {
    const groupId = e.currentTarget.dataset.id
    wx.navigateTo({ url: `/pages/preview/index?groupId=${groupId}` })
  }
})
