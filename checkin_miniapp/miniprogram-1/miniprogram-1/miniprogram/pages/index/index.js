// pages/index/index.js
const fmt = require('../../utils/format.js')
const treeHelper = require('../../utils/treeHelper.js')
const {
  checkCanCheckin,
  getGroupInfo,
  executeWheelFlow
} = require('../../utils/punishment.js')

// 静态声明图片路径，避免 ignoreDevUnusedFiles 过滤动态生成的 stage-N.png
const TREE_IMAGE_ASSETS = treeHelper.getAllTreeImageAssets()

function isInCheckinTimeRange(timeRange) {
  if (!timeRange || !timeRange.start || !timeRange.end) return true
  const parseMinutes = (str) => {
    const [h, m] = String(str || '00:00').split(':').map(Number)
    return h * 60 + m
  }
  const now = new Date()
  const utc = now.getTime() + now.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const current = beijing.getHours() * 60 + beijing.getMinutes()
  const start = parseMinutes(timeRange.start)
  const end = parseMinutes(timeRange.end)
  if (start <= end) return current >= start && current <= end
  return current >= start || current <= end
}

Page({
  /**
   * 页面的初始数据
   */
  data: {
    // 小组信息
    groupInfo: {
      id: '',
      name: '加载中...',
      icon: '🌳',
      isPublic: false,
      memberCount: 0,
      maxMembers: 8
    },
    checkinType: 'button',

    // 今日打卡状态
    todayCheckin: {
      checkedCount: 0,
      totalMembers: 0,
      progressPercent: 0,
      deadlineLabel: '截止时间',
      deadline: '23:59'
    },

    // 小组树木信息（顶部展示卡片用）
    currentSpecies: 'oak',
    currentStage: 'seed',
    currentEnergy: 0,
    energyProgress: { percent: 0, displayText: '0/2400' },
    treeImagePath: TREE_IMAGE_ASSETS[0],
    treeName: '橡树·种子',
    imageLoadError: false,

    // 共振树信息
    treeInfo: {
      level: 0,
      currentEnergy: 0,
      maxEnergy: 800,
      image: '/images/trees/oak/stage-0.png',
      stage: '种子'
    },

    // 连续全勤天数
    streakDays: 0,

    // 是否已打卡
    hasCheckedIn: false,

    // 成员列表
    memberList: [],

    // 当前 Tab
    currentTab: 'tree',

    // 打卡弹窗数据
    showPopup: false,
    habits: [],

    // 加载状态
    loading: true,

    // 我的小组列表（用于切换）
    myGroups: [],
    showGroupPicker: false,

    // 轮盘弹窗相关
    showWheel: false,
    wheelMissDate: '',
    wheelHabitName: '',
    wheelHabitId: '',
    wheelGroupId: '',
    wheelAdventureList: [],
    wheelGroupQueue: [],
    userOpenid: '',
  },

  /**
   * 生命周期函数--监听页面加载
   */
  async onLoad(options) {
    let groupId = options.groupId || wx.getStorageSync('currentGroupId') || ''
    if (groupId) {
      this.setData({ 'groupInfo.id': groupId })
      wx.setStorageSync('currentGroupId', groupId)
    }

    // 注册事件监听：其他页面修改了小组数据时自动刷新
    const app = getApp()
    this._onGroupDataChanged = (payload) => {
      if (!payload || !payload.groupId || payload.groupId === this.data.groupInfo.id) {
        this.refreshData()
        this.loadMyGroups()
      }
    }
    app.on('groupDataChanged', this._onGroupDataChanged)

    // 注册事件监听：修改昵称/头像后刷新成员列表（先锋榜）
    this._onUserDataChanged = () => {
      this.loadMembers()   // 刷新先锋榜/成员列表
      this.loadGroupData() // 刷新小组信息（如果有成员昵称变更影响）
    }
    app.on('userDataChanged', this._onUserDataChanged)

    await this.initPage()
  },

  onReady() {
    console.log('共振树页面渲染完成');
  },

  onShow() {
    // 1. 先从统一存储读取 currentGroup，保证能量/形态和其他页面一致
    this.syncFromCurrentGroupStorage()

    const storedGroupId = wx.getStorageSync('currentGroupId') || ''
    if (storedGroupId && storedGroupId !== this.data.groupInfo.id) {
      this.setData({ 'groupInfo.id': storedGroupId })
    } else if (!this.data.groupInfo.id) {
      this.resolveCurrentGroup().then(() => {
        this.refreshData()
        this.loadMyGroups()
        this.checkAndShowWheel()
      })
      return
    }
    this.refreshData()
    this.loadMyGroups()
    this.checkAndShowWheel()
  },

  /**
   * 从 wx.getStorageSync('currentGroup') 读取最新数据刷新 UI
   * 目的：首页能量/形态与图鉴页、小组详情页保持一致
   */
  syncFromCurrentGroupStorage() {
    try {
      const stored = getApp().readCurrentGroup()
      if (!stored) return
      const species = stored.currentSpecies || stored.currentTreeType || this.data.currentSpecies || 'oak'
      const energy = Number(stored.currentEnergy || 0)
      const stage = treeHelper.getStageByEnergy(energy)
      const progress = treeHelper.getEnergyProgress(energy)
      const patch = {
        currentSpecies: species,
        currentStage: stage.code,
        currentEnergy: energy,
        energyProgress: progress,
        treeImagePath: treeHelper.getTreeImagePath(species, stage.code),
        treeName: `${treeHelper.getSpeciesName(species)}·${stage.name}`,
        imageLoadError: false,
        'treeInfo.level': stage.code,
        'treeInfo.currentEnergy': energy,
        'treeInfo.maxEnergy': 2400,
        'treeInfo.image': treeHelper.getTreeImagePath(species, stage.code),
        'treeInfo.stage': stage.name
      }
      if (stored.name) patch['groupInfo.name'] = stored.name
      if (stored.memberCount != null) patch['groupInfo.memberCount'] = stored.memberCount
      if (stored.maxMembers != null) patch['groupInfo.maxMembers'] = stored.maxMembers
      if (stored.checkedCount != null) {
        patch['todayCheckin.checkedCount'] = Number(stored.checkedCount) || 0
      }
      this.setData(patch)
      if (stored.checkedCount != null) {
        this.updateProgressPercent(Number(stored.checkedCount) || 0)
      }
    } catch (err) {
      console.error('syncFromCurrentGroupStorage 失败', err)
    }
  },

  onHide() {
    console.log('共振树页面隐藏');
  },

  onUnload() {
    // 页面卸载时清理事件监听，防止内存泄漏
    const app = getApp()
    if (this._onGroupDataChanged) {
      app.off('groupDataChanged', this._onGroupDataChanged)
      this._onGroupDataChanged = null
    }
    if (this._onUserDataChanged) {
      app.off('userDataChanged', this._onUserDataChanged)
      this._onUserDataChanged = null
    }
    console.log('共振树页面卸载');
  },

  onPullDownRefresh() {
    this.refreshData();
    wx.stopPullDownRefresh();
  },

  onShareAppMessage() {
    const { groupInfo } = this.data;
    return {
      title: `${groupInfo.name} - 共振树`,
      path: `/pages/index/index?groupId=${groupInfo.id}`,
      imageUrl: '/images/share-tree.png'
    };
  },

  /**
   * 数据加载和刷新
   */
  async getUserOpenid() {
    let openid = wx.getStorageSync('openid')
    if (openid) {
      this.setData({ userOpenid: openid })
      return openid
    }
    try {
      const res = await wx.cloud.callFunction({ name: 'getUserInfo' })
      openid = res.result?.openid
      if (openid) {
        wx.setStorageSync('openid', openid)
        this.setData({ userOpenid: openid })
      }
      return openid
    } catch (err) {
      console.error('获取openid失败:', err)
      return null
    }
  },

  async initPage() {
    await this.getUserOpenid()
    this.setData({ loading: true })
    await this.resolveCurrentGroup()
    await this.loadMyGroups()
    await this.loadGroupData()
    await this.loadMembers()
    await this.checkTodayStatus()
    this.loadCheckinDraft()
    this.setData({ loading: false })
  },

  async resolveCurrentGroup() {
    if (this.data.groupInfo.id) return
    try {
      const res = await wx.cloud.callFunction({ name: 'getMyGroups', data: {} })
      const groups = res.result?.groups || []
      if (groups.length > 0) {
        const groupId = groups[0].groupId || groups[0].id
        this.setData({ 'groupInfo.id': groupId })
        wx.setStorageSync('currentGroupId', groupId)
      }
    } catch (err) {
      console.error('获取当前小组失败', err)
    }
  },

  async loadMyGroups() {
    try {
      const res = await wx.cloud.callFunction({ name: 'getMyGroups', data: {} })
      if (res.result?.success) {
        const currentId = this.data.groupInfo.id
        const myGroups = (res.result.groups || []).map((g) => ({
          id: g.groupId || g.id,
          name: g.name,
          icon: g.icon || '🌳',
          memberCount: g.memberCount || 0,
          isCurrent: (g.groupId || g.id) === currentId
        }))
        this.setData({ myGroups })
      }
    } catch (err) {
      console.error('获取我的小组列表失败', err)
    }
  },

  getDefaultHabits() {
    const group = {
      checkinType: this.data.checkinType,
      checkinTimeRange: this.data.checkinTimeRange,
      textCheckinMinLength: this.data.textCheckinMinLength,
      groupName: this.data.groupInfo.name
    }
    return fmt.buildHabitsFromGroup(group)
  },

  getTodayDate() {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  },

  getCheckinDraftKey() {
    return `checkin_draft_${this.data.groupInfo.id}_${this.getTodayDate()}`
  },

  loadCheckinDraft() {
    if (this.data.hasCheckedIn) {
      this.clearCheckinDraft()
      return
    }
    try {
      const draft = wx.getStorageSync(this.getCheckinDraftKey())
      if (draft && Array.isArray(draft) && draft.length > 0) {
        this.setData({ habits: draft })
      }
    } catch (err) {
      console.error('读取打卡草稿失败', err)
    }
  },

  saveCheckinDraft(habits) {
    try {
      wx.setStorageSync(this.getCheckinDraftKey(), habits)
    } catch (err) {
      console.error('保存打卡草稿失败', err)
    }
  },

  clearCheckinDraft() {
    try {
      wx.removeStorageSync(this.getCheckinDraftKey())
    } catch (err) {
      console.error('清除打卡草稿失败', err)
    }
  },

  async loadGroupData() {
    if (!this.data.groupInfo.id) return
    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: { groupId: this.data.groupInfo.id }
      })

      if (res.result && res.result.success) {
        const group = res.result
        const timeDisplay = fmt.getCheckinTimeDisplay(group)
        const habits = fmt.buildHabitsFromGroup(group)

        // 统一字段归一化：所有跟能量/树种相关的字段都从同一个来源取值
        const species = group.currentSpecies || group.currentTreeType || 'oak'
        const energy = treeHelper.getGroupCurrentEnergy(group)
        const lifetimeEnergy = Number(group.lifetimeEnergy || group.totalEnergy || energy)
        const consecutiveFullDays = Number(group.consecutiveFullDays || group.userContinuousDays || 0)
        const checkedCount = Number(group.todayCheckedInCount || 0)
        const memberCount = Number(group.memberCount || 0)

        // 使用 treeHelper 统一计算形态/进度/图片路径（避免每个页面硬编码）
        const stage = treeHelper.getStageByEnergy(energy)
        const progress = treeHelper.getEnergyProgress(energy)

        // ====== 关键：写入统一存储 currentGroup，供图鉴页/详情页等所有页面读取 ======
        const unifiedGroup = {
          groupId: this.data.groupInfo.id,
          name: group.groupName,
          currentEnergy: energy,
          lifetimeEnergy: lifetimeEnergy,
          currentSpecies: species,
          memberCount: memberCount,
          totalMembers: group.maxMembers || memberCount || 8,
          checkedCount: checkedCount,
          consecutiveFullDays: consecutiveFullDays,
          unlockedSpecies: group.unlockedSpecies || [{ species: 'oak', name: '橡树', finalStage: 'mature', finalEnergy: 0, unlockDate: new Date().toISOString() }],
          treeLevel: group.treeLevel,
          isPublic: group.isPublic,
          isLeader: group.isLeader === true || group.role === 'leader',
          punishMode: group.punishMode
        }
        getApp().saveCurrentGroup(unifiedGroup)
        // 同时写回全局缓存
        getApp().setGroupCache(this.data.groupInfo.id, group)

        this.setData({
          'groupInfo.name': group.groupName,
          'groupInfo.memberCount': memberCount,
          'groupInfo.maxMembers': group.maxMembers || 8,
          'groupInfo.isPublic': group.isPublic,
          currentSpecies: species,
          currentStage: stage.code,
          currentEnergy: energy,
          energyProgress: progress,
          treeImagePath: treeHelper.getTreeImagePath(species, stage.code),
          treeName: `${treeHelper.getSpeciesName(species)}·${stage.name}`,
          imageLoadError: false,
          'treeInfo.currentEnergy': energy,
          'treeInfo.maxEnergy': 2400,
          'treeInfo.level': stage.code,
          'treeInfo.image': treeHelper.getTreeImagePath(species, stage.code),
          'treeInfo.stage': stage.name,
          'todayCheckin.checkedCount': checkedCount,
          'todayCheckin.deadlineLabel': timeDisplay.label,
          'todayCheckin.deadline': timeDisplay.value,
          streakDays: group.userContinuousDays || 0,
          checkinType: group.checkinType || 'button',
          checkinTimeRange: group.checkinTimeRange,
          textCheckinMinLength: group.textCheckinMinLength || 20,
          habits: this.data.hasCheckedIn ? habits : (this.data.habits.length ? this.data.habits : habits)
        })
        this.updateProgressPercent(checkedCount)
      } else {
        wx.showToast({ title: res.result?.message || '加载小组失败', icon: 'none' })
      }
    } catch (err) {
      console.error('调用 getGroupData 失败', err)
    }
  },

  async loadMembers() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMembers',
        data: { groupId: this.data.groupInfo.id }
      })

      if (res.result && res.result.success) {
        const members = res.result.members || []
        const memberList = members.map((item, index) => ({
          id: index + 1,
          name: item.nickName || '新用户',
          initial: (item.nickName || '新用户').charAt(0),
          streak: item.continuousDays || 0,
          openid: item.openid,
          role: item.role
        }))
        this.setData({ memberList })
      } else {
        console.error('获取成员列表失败', res.result?.message)
      }
    } catch (err) {
      console.error('调用 getMembers 失败', err)
    }
  },

  async checkTodayStatus() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'checkTodayStatus',
        data: { groupId: this.data.groupInfo.id }
      })

      if (res.result && res.result.success) {
        const hasCheckedIn = res.result.hasCheckedIn
        this.setData({ hasCheckedIn })
        if (hasCheckedIn) {
          this.clearCheckinDraft()
          this.setData({ habits: this.getDefaultHabits() })
        } else {
          this.loadCheckinDraft()
        }
      } else {
        console.error('获取打卡状态失败', res.result?.message)
      }
    } catch (err) {
      console.error('调用 checkTodayStatus 失败', err)
    }
  },

  refreshData() {
    console.log('刷新共振树页面数据');
    this.loadGroupData()
    this.loadMembers()
    this.checkTodayStatus()
  },

  updateProgressPercent(checkedCount) {
    const count = checkedCount != null ? checkedCount : (this.data.todayCheckin.checkedCount || 0)
    const totalMembers = Number(this.data.groupInfo.memberCount) || 0
    const percent = totalMembers > 0 ? Math.floor((count / totalMembers) * 100) : 0
    this.setData({
      'todayCheckin.checkedCount': count,
      'todayCheckin.progressPercent': percent
    })
  },

  /**
   * 导航栏交互
   */
  async onSwitchGroup() {
    await this.loadMyGroups()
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

  async onSelectGroup(e) {
    const groupId = e.currentTarget.dataset.id
    if (!groupId || groupId === this.data.groupInfo.id) {
      this.setData({ showGroupPicker: false })
      return
    }

    wx.setStorageSync('currentGroupId', groupId)
    this.setData({
      'groupInfo.id': groupId,
      showGroupPicker: false,
      showPopup: false,
      hasCheckedIn: false,
      habits: []
    })

    wx.showLoading({ title: '切换中...' })
    await this.loadGroupData()
    await this.loadMembers()
    await this.checkTodayStatus()
    this.loadCheckinDraft()
    await this.loadMyGroups()
    wx.hideLoading()
    wx.showToast({ title: '已切换小组', icon: 'success' })
  },

  goToCalendar() {
    console.log('点击了日历图标');
    wx.navigateTo({
      url: '/pages/checkin-calendar/index',
      success: () => console.log('跳转成功'),
      fail: (err) => console.error('跳转失败', err)
    })
  },

  onTreeImageError() {
    this.setData({ imageLoadError: true })
  },

  goToTreeGallery() {
    const groupId = this.data.groupInfo.id || ''
    wx.navigateTo({
      url: '/pages/tree-gallery/index?groupId=' + groupId
    })
  },

    /**
     * 将数据库/API 层的 punishMode 规范化为前端 UI 层值
     *   'fun' | 'dare'              -> 'dare' (大冒险)
     *   'hard' | 'donate' | 'donation' -> 'donation' (公益)
     *   'mild' | null/undefined       -> 'mild' (无惩罚)
     */
    normalizePunishMode(raw) {
      if (!raw) return 'mild'
      const m = String(raw).toLowerCase()
      if (m === 'fun' || m === 'dare') return 'dare'
      if (m === 'hard' || m === 'donate' || m === 'donation') return 'donation'
      return 'mild'
    },

    /**
   * 轮盘惩罚相关 - 遍历所有小组独立检查缺卡情况
   * 每个开启大冒险模式且用户缺卡的小组，都应独立弹出一个惩罚轮盘
   */
    async checkAndShowWheel() {
      console.log('checkAndShowWheel 被调用了')
      try {
        const userId = this.data.userOpenid
        if (!userId) return

        // 1. 获取用户所有小组列表，并将 punishMode 规范化为 UI 值
        const groupsRes = await wx.cloud.callFunction({
          name: 'getMyGroups',
          data: {}
        })
        const allGroups = (groupsRes.result?.groups || [])
          .map((g) => ({
            id: g.groupId || g.id,
            name: g.name,
            punishMode: this.normalizePunishMode(g.punishMode),
            rawPunishMode: g.punishMode,
            adventureList: g.adventureList || []
          }))

        if (allGroups.length === 0) return

        const yesterday = this.getYesterdayDate()
        console.log('[首页] 小组惩罚模式（原始->UI）:',
          allGroups.map((g) => `${g.name}: ${g.rawPunishMode} -> ${g.punishMode}`))

        // 2. 对每个小组独立检查：大冒险模式 + 昨天缺卡 + 无已有惩罚
        const pendingQueue = []
        for (const g of allGroups) {
          // 只处理大冒险模式且设置了冒险内容的小组（使用规范化后的 UI 值判断）
          if (g.punishMode !== 'dare') continue
          if (!g.adventureList || g.adventureList.length === 0) continue

          // 2.1 检查该小组昨天是否缺卡
          const missInfo = await this.checkMissCheckin(g.id, yesterday)
          if (!missInfo.hasMiss) continue

          // 2.2 检查该小组该日期是否已有惩罚记录
          const hasExisting = await this.checkExistingPunishment(g.id, yesterday)
          if (hasExisting) continue

          // 2.3 加入待弹队列
          pendingQueue.push({
            groupId: g.id,
            groupName: g.name,
            missDate: yesterday,
            habitName: '打卡',
            habitId: '',
            adventureList: g.adventureList
          })
        }

        if (pendingQueue.length === 0) {
          console.log('没有小组需要弹出惩罚轮盘')
          return
        }

        console.log(`需要为 ${pendingQueue.length} 个小组依次弹出惩罚轮盘`)
        this.setData({ wheelGroupQueue: pendingQueue })
        this.showNextWheel()
      } catch (err) {
        console.error('检查轮盘触发失败:', err)
      }
    },

    /**
     * 弹出队列中下一个小组的轮盘
     */
    showNextWheel() {
      const queue = this.data.wheelGroupQueue
      if (!queue || queue.length === 0) return

      const next = queue[0]
      const remaining = queue.slice(1)
      this.setData({
        showWheel: true,
        wheelGroupQueue: remaining,
        wheelMissDate: next.missDate,
        wheelHabitName: next.habitName || '打卡',
        wheelHabitId: next.habitId || '',
        wheelGroupId: next.groupId,
        wheelAdventureList: next.adventureList
      })
    },

    /**
     * 获取昨天的日期
     */
    getYesterdayDate() {
      const date = new Date()
      date.setDate(date.getDate() - 1)
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    },

    /**
     * 检查指定小组、指定日期是否有缺卡
     * @param {string} groupId - 小组ID
     * @param {string} date - 日期 YYYY-MM-DD
     */
    async checkMissCheckin(groupId, date) {
      try {
        if (!groupId) return { hasMiss: false }
        const res = await wx.cloud.callFunction({
          name: 'checkTodayStatus',
          data: {
            groupId: groupId,
            date: date
          }
        })

        if (res.result && res.result.success && !res.result.hasCheckedIn) {
          return { hasMiss: true, habitName: '打卡', habitId: '' }
        }
        return { hasMiss: false }
      } catch (err) {
        console.error('检查缺卡失败:', err)
        return { hasMiss: false }
      }
    },

    /**
     * 检查指定小组是否已有该日期的惩罚记录（按小组独立查重）
     * @param {string} groupId - 小组ID
     * @param {string} missDate - 缺卡日期
     */
    async checkExistingPunishment(groupId, missDate) {
      try {
        const res = await wx.cloud.callFunction({
          name: 'getMyPunishments',
          data: { groupId: groupId }
        })

        if (res.result?.success) {
          const punishments = res.result.punishments || []
          const existing = punishments.find((p) =>
            (p.missDate === missDate || p.date === missDate) &&
            (p.groupId === groupId)
          )
          return !!existing
        }
        return false
      } catch (err) {
        console.error('检查已有惩罚失败:', err)
        return false
      }
    },

  /**
   * 轮盘完成回调
   */
  async onWheelComplete(e) {
    console.log('轮盘完成回调:', e.detail);

    const { selectedPunish, missDate, habitId, groupId } = e.detail;

    if (!selectedPunish) {
      console.error('没有选中的惩罚');
      return;
    }

    try {
      // 关键修复：直接使用轮盘选中的内容，不再重新抽取
      const result = await wx.cloud.callFunction({
        name: 'createDarePunishment',
        data: {
          groupId: groupId,
          habitId: habitId,
          missDate: missDate,
          dareContent: selectedPunish.name  // 直接传入选中的惩罚内容
        }
      });

      if (result.result.success) {
        wx.showToast({
          title: `惩罚：${selectedPunish.name}`,
          icon: 'success',
          duration: 2000
        });
      } else {
        wx.showToast({
          title: result.result?.message || '保存失败',
          icon: 'none'
        });
      }
    } catch (err) {
      console.error('保存惩罚失败:', err);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // 轮盘关闭回调 - 如果队列中还有其他小组需要弹轮盘，则依次弹出
  onWheelClose() {
    console.log('关闭轮盘')
    this.setData({
      showWheel: false,
      wheelMissDate: '',
      wheelHabitName: '',
      wheelHabitId: '',
      wheelGroupId: '',
      wheelAdventureList: []
    }, () => {
      // 关闭当前轮盘后，检查是否有下一个小组需要弹出
      const queue = this.data.wheelGroupQueue
      if (queue && queue.length > 0) {
        this.showNextWheel()
      }
    })
  },

  /**
   * 小组卡片交互
   */
  onGroupCardTap() {
    wx.navigateTo({
      url: '/pages/group-detail/index?groupId=' + this.data.groupInfo.id
    });
  },

  /**
   * 打卡相关
   */
  async onCheckIn() {
    if (!this.data.groupInfo.id) {
      wx.showToast({ title: '请先加入或创建小组', icon: 'none' })
      return
    }
    if (this.data.hasCheckedIn) {
      wx.showToast({ title: '今天已经打过卡啦', icon: 'none' })
      return
    }

    // 修复问题4.3：打卡拦截 - 检查是否有未完成的惩罚
    try {
      const userId = this.data.userOpenid
      const checkResult = await checkCanCheckin(userId)
      if (!checkResult.canCheckin) {
        wx.showModal({
          title: '无法打卡',
          content: `请先完成惩罚：${checkResult.punishContent}\n剩余时间：${checkResult.remainTime}`,
          showCancel: true,
          cancelText: '取消',
          confirmText: '查看惩罚',
          success: (res) => {
            if (res.confirm) {
              wx.navigateTo({
                url: '/pages/punish-list/index'
              })
            }
          }
        })
        return
      }
    } catch (err) {
      console.error('惩罚检查失败:', err)
    }

    if (this.data.checkinType === 'button') {
      const range = this.data.checkinTimeRange
      if (range && range.start && range.end && !isInCheckinTimeRange(range)) {
        wx.showModal({
          title: '不在打卡时段',
          content: `请在 ${range.start} ~ ${range.end} 内打卡（北京时间）`,
          showCancel: false
        })
        return
      }
      await this.doCheckIn()
      return
    }
    this.setData({ showPopup: true })
  },

  onPopupClose() {
    this.setData({ showPopup: false });
  },

  onPopupSync(e) {
    const habits = e.detail.habits || []
    if (habits.length > 0) {
      this.setData({ habits })
      this.saveCheckinDraft(habits)
    }
  },

  async onHabitComplete(e) {
    const { habitId, type, imagePath, checkinTime, textContent } = e.detail
    const habits = this.data.habits.map(h => {
      if (h.id !== habitId) return h
      return {
        ...h,
        completed: true,
        imagePath: imagePath || h.imagePath,
        cloudFileId: String(imagePath || '').startsWith('cloud://') ? imagePath : (h.cloudFileId || null),
        textContent: textContent || h.textContent,
        checkinTime: checkinTime || h.checkinTime,
        uploadStatus: type === 'text' ? '待审核' : '已上传'
      }
    })
    this.setData({ habits })
    this.saveCheckinDraft(habits)

    if (type === 'button' && this.data.checkinType === 'button' && habits.every(h => h.completed)) {
      await this.doCheckIn()
      if (this.data.hasCheckedIn) {
        this.setData({ showPopup: false, habits: this.getDefaultHabits() })
        this.clearCheckinDraft()
      }
    }
  },

  async onPopupSubmit(e) {
    const submitted = e.detail?.habits || []
    if (submitted.length) {
      const habits = (this.data.habits || []).map((h) => {
        const match = submitted.find((s) => s.id === h.id)
        if (!match) return h
        const cloudFileId = match.cloudFileId
          || (String(match.imagePath || '').startsWith('cloud://') ? match.imagePath : '')
          || h.cloudFileId
          || ''
        return {
          ...h,
          completed: match.completed,
          imagePath: match.imagePath || h.imagePath,
          cloudFileId: cloudFileId || null,
          checkinTime: match.checkinTime || h.checkinTime
        }
      })
      this.setData({ habits })
    }
    await this.doCheckIn()
    if (this.data.hasCheckedIn) {
      this.setData({ showPopup: false, habits: this.getDefaultHabits() })
      this.clearCheckinDraft()
    }
  },

  async uploadCheckinImage(filePath) {
    const ext = (filePath.match(/\.(\w+)$/) || [, 'jpg'])[1]
    const cloudPath = `checkins/${this.data.groupInfo.id}/${Date.now()}.${ext}`
    const uploadRes = await wx.cloud.uploadFile({ cloudPath, filePath })
    return uploadRes.fileID
  },

  async doCheckIn(extra = {}) {
    if (this.data.hasCheckedIn) {
      wx.showToast({ title: '今天已经打过卡啦', icon: 'none' })
      return
    }

    wx.showLoading({ title: '打卡中...', mask: true })

    try {
      const payload = { groupId: this.data.groupInfo.id, ...extra }
      if (this.data.checkinType === 'text') {
        const textHabit = (this.data.habits || []).find(h => h.completed && h.textContent)
        if (textHabit) payload.textContent = String(textHabit.textContent).trim()
      } else {
        const completedHabit = (this.data.habits || []).find(h => h.completed && (h.cloudFileId || h.imagePath))
        const cloudFileId = completedHabit
          ? (completedHabit.cloudFileId
            || (String(completedHabit.imagePath || '').startsWith('cloud://') ? completedHabit.imagePath : ''))
          : ''
        if (cloudFileId) {
          payload.imageFileId = cloudFileId
        } else if (completedHabit && completedHabit.imagePath && !String(completedHabit.imagePath).startsWith('http')) {
          payload.imageFileId = await this.uploadCheckinImage(completedHabit.imagePath)
        } else if (this.data.checkinType === 'photo' && !payload.imageFileId) {
          wx.hideLoading()
          wx.showToast({ title: '请先上传打卡照片', icon: 'none' })
          return
        }
      }

      const res = await wx.cloud.callFunction({
        name: 'checkin',
        data: payload
      })

      wx.hideLoading()

      if (res.result && res.result.success) {
        const msg = res.result.message || '打卡成功！'
        wx.showToast({ title: msg, icon: 'success' })
        this.setData({ hasCheckedIn: true })
        this.clearCheckinDraft()
        if (res.result.todayCheckedInCount != null) {
          this.updateProgressPercent(Number(res.result.todayCheckedInCount) || 0)
          const stored = getApp().readCurrentGroup() || {}
          getApp().saveCurrentGroup({
            ...stored,
            groupId: this.data.groupInfo.id,
            checkedCount: Number(res.result.todayCheckedInCount) || 0
          })
        }
        await this.loadGroupData()
        await this.loadMembers()
        // 注意：树木等级由 dailySettlement 云函数每天凌晨统一结算，前端不实时升级
        // 清理缓存并触发事件，通知其他页面（我的页、小组详情）刷新数据
        getApp().clearGroupCache(this.data.groupInfo.id)
        getApp().emit('groupDataChanged', {
          groupId: this.data.groupInfo.id,
          source: 'checkin'
        })
      } else {
        const failMsg = res.result?.message || '打卡失败'
        if (failMsg.length > 14) {
          wx.showModal({ title: '打卡失败', content: failMsg, showCancel: false })
        } else {
          wx.showToast({ title: failMsg, icon: 'none' })
        }
      }
    } catch (err) {
      wx.hideLoading()
      console.error('调用 checkin 失败', err)
      const errMsg = String(err.errMsg || err.message || '')
      if (errMsg.includes('wx-server-sdk') || errMsg.includes('FUNCTIONS_EXECUTE_FAIL')) {
        wx.showModal({
          title: '打卡失败',
          content: '云函数 checkin 未正确部署，请在开发者工具中右键 checkin → 上传并部署：云端安装依赖',
          showCancel: false
        })
      } else {
        wx.showToast({ title: '打卡失败，请重试', icon: 'none' })
      }
    }
  },

  /**
   * 成员相关
   */
  onViewAllMembers() {
    wx.navigateTo({
      url: '/pages/members/index?groupId=' + this.data.groupInfo.id
    });
  },

  onMemberTap(e) {
    const memberId = e.currentTarget.dataset.id;
    const member = this.data.memberList.find(m => m.id === memberId);

    if (!member) return;

    wx.showActionSheet({
      itemList: ['点赞鼓励', '提醒打卡', '查看详情'],
      success: (res) => {
        switch (res.tapIndex) {
          case 0:
            wx.cloud.callFunction({
              name: 'praiseMember',
              data: { groupId: this.data.groupInfo.id, memberOpenid: member.openid }
            }).then((res) => {
              const msg = res.result?.success ? `给 ${member.name} 点了个赞` : (res.result?.message || '点赞失败')
              wx.showToast({ title: msg, icon: res.result?.success ? 'success' : 'none' })
            })
            break;
          case 1:
            wx.showToast({ title: `已提醒 ${member.name} 打卡`, icon: 'success' });
            break;
          case 2:
            wx.navigateTo({
              url: '/pages/member-detail/member-detail?memberId=' + memberId
            });
            break;
        }
      }
    });
  }
})
