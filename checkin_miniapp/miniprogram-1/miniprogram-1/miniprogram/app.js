// app.js
App({
  onLaunch: function () {
    wx.cloud.init({
      env: 'cloud1-d1ghsbysp81d49487',
      traceUser: true
    })
  },

  /**
   * =========================================================
   * 简易事件总线 — 用于跨页面数据同步
   * 使用方式：
   *   const app = getApp()
   *   app.on('groupDataChanged', (payload) => { ... })
   *   app.emit('groupDataChanged', { groupId: 'xxx' })
   *   app.off('groupDataChanged', fn)
   * =========================================================
   */
  _eventListeners: {},

  on(event, fn) {
    if (!this._eventListeners[event]) this._eventListeners[event] = []
    this._eventListeners[event].push(fn)
  },

  off(event, fn) {
    if (!this._eventListeners[event]) return
    if (!fn) {
      // 未指定函数时移除该事件的所有监听
      this._eventListeners[event] = []
      return
    }
    this._eventListeners[event] = this._eventListeners[event].filter((f) => f !== fn)
  },

  emit(event, payload) {
    const list = this._eventListeners[event] || []
    list.forEach((fn) => {
      try { fn(payload) } catch (e) { console.error('[eventBus] 监听函数异常', event, e) }
    })
  },

  /**
   * 全局小组数据缓存（按 groupId 存储最近一次获取的 info）
   * 用于减少重复的 getGroupData 云函数调用
   * key: groupId, value: { name, memberCount, totalEnergy, treeLevel, ..., updatedAt }
   */
  groupCache: {},

  setGroupCache(groupId, data) {
    if (!groupId || !data) return
    this.groupCache[groupId] = { ...data, updatedAt: Date.now() }
  },

  getGroupCache(groupId) {
    const c = this.groupCache[groupId]
    // 30 秒内的缓存认为有效，超过则让页面重新拉取（防止数据过于陈旧）
    if (c && Date.now() - c.updatedAt < 30 * 1000) return c
    return null
  },

  clearGroupCache(groupId) {
    if (groupId) {
      delete this.groupCache[groupId]
    } else {
      this.groupCache = {}
    }
  },

  /**
   * =========================================================
   * 统一小组数据存储（所有展示能量/形态/树种的页面统一从此读取）
   * 数据结构：{ groupId, name, currentEnergy, lifetimeEnergy, currentSpecies,
   *            memberCount, totalMembers, checkedCount, consecutiveFullDays,
   *            unlockedSpecies, ... }
   * =========================================================
   */
  saveCurrentGroup(data) {
    if (!data) return
    try {
      wx.setStorageSync('currentGroup', { ...data, updatedAt: Date.now() })
    } catch (e) {
      console.error('[app] saveCurrentGroup 失败', e)
    }
  },

  readCurrentGroup() {
    try {
      const d = wx.getStorageSync('currentGroup')
      return d && typeof d === 'object' ? d : null
    } catch (e) {
      return null
    }
  },

  clearCurrentGroup() {
    try { wx.removeStorageSync('currentGroup') } catch (e) {}
  },

  /**
   * =========================================================
   * 全局用户信息缓存 + 本地存储
   * 事件：userDataChanged —— 修改昵称/头像/资料后触发
   * 所有展示昵称/头像的页面监听该事件并重新从云端拉取
   * =========================================================
   */
  userCache: null,

  setUserCache(data) {
    if (!data) return
    this.userCache = { ...data, updatedAt: Date.now() }
    try {
      // 同时写入本地存储，保证下次打开小程序有最新昵称
      wx.setStorageSync('userProfile', {
        nickName: data.nickName || data.userName || data.nickname || '',
        avatarUrl: data.avatarUrl || '',
        slogan: data.slogan || data.userSlogan || '',
        openid: data.openid || ''
      })
    } catch (e) {
      // 静默忽略存储失败
    }
  },

  getUserCache() {
    const c = this.userCache
    if (c && Date.now() - c.updatedAt < 60 * 1000) return c
    // 若内存缓存失效，再尝试从本地存储读取
    try {
      const local = wx.getStorageSync('userProfile')
      if (local && local.nickName) {
        this.userCache = { ...local, updatedAt: Date.now() }
        return this.userCache
      }
    } catch (e) {}
    return null
  },

  clearUserCache() {
    this.userCache = null
    try { wx.removeStorageSync('userProfile') } catch (e) {}
  }
})
