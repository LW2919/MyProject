// pages/test-punishment/test-punishment.js
// 惩罚测试页 - 模拟用户缺卡，直接触发大冒险惩罚
// 说明：与「我的页面」完全相同的方式获取小组列表（调用 getMyGroups 云函数）

Page({
  data: {
    groups: [],
    loading: true,
    errorMsg: '',

    // 轮盘弹窗相关
    showWheel: false,
    wheelMissDate: '',
    wheelHabitName: '',
    wheelHabitId: '',
    wheelGroupId: '',
    wheelGroupName: '',
    wheelAdventureList: []
  },

  onLoad() {
    this.loadGroups()
  },

  onShow() {
    // 回到该页面时也刷新一次（避免从其他页返回时数据过期）
    if (!this.data.loading && this.data.groups.length === 0) {
      this.loadGroups()
    }
  },

  onPullDownRefresh() {
    this.loadGroups().finally(() => wx.stopPullDownRefresh())
  },

  /**
   * 将数据库/API 层的 punishMode 统一规范化为前端 UI 层模式值
   *   'fun'  | 'dare'                -> 'dare'     (大冒险)
   *   'hard' | 'donate' | 'donation'  -> 'donation' (公益)
   *   'mild' | null/undefined/''     -> 'mild'     (无惩罚)
   */
  normalizePunishMode(raw) {
    if (!raw) return 'mild'
    const m = String(raw).toLowerCase()
    if (m === 'fun' || m === 'dare') return 'dare'
    if (m === 'hard' || m === 'donate' || m === 'donation') return 'donation'
    if (m === 'mild') return 'mild'
    return 'mild'
  },

  /**
   * 规范化后的 punishMode 映射到中文显示
   */
  getModeText(mode) {
    if (mode === 'dare') return '大冒险'
    if (mode === 'donation') return '公益捐款'
    if (mode === 'mild') return '无惩罚'
    return '未设置'
  },

  /**
   * 加载当前用户加入的所有小组
   * 与「我的页面 (pages/my/index.js -> loadMyGroups)」完全相同：
   *   直接调用 getMyGroups 云函数
   */
  async loadGroups() {
    this.setData({ loading: true, errorMsg: '', groups: [] })
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMyGroups',
        data: {}
      })

      console.log('[测试页] getMyGroups 返回:', JSON.stringify(res.result))

      if (res.result && res.result.success) {
        const rawGroups = res.result.groups || []
        console.log('[测试页] 原始小组数量:', rawGroups.length)

        // 与我的页面一致的字段映射 + punishMode 规范化
        const groups = rawGroups.map((item) => {
          const rawMode = item.punishMode
          const uiMode = this.normalizePunishMode(rawMode)
          return {
            groupId: item.id || item.groupId,
            name: item.name,
            icon: item.icon || '🌳',
            bgColor: item.bgColor || '#E8F5E9',
            todayCheckin: item.todayCheckin || 0,
            memberCount: item.memberCount || 0,
            // 惩罚模式相关
            rawPunishMode: rawMode,       // 原始值（调试用）
            punishMode: uiMode,            // 规范化后的 UI 判断值
            modeText: this.getModeText(uiMode),
            // 大冒险任务库
            adventureList: item.adventureList || []
          }
        })

        console.log('[测试页] 小组映射结果:',
          groups.map((g) => `${g.name}(${g.groupId}): ${g.rawPunishMode} -> ${g.punishMode}`))

        this.setData({ groups, loading: false })

        if (groups.length === 0) {
          this.setData({ errorMsg: '你还没有加入任何小组' })
        }
      } else {
        const msg = res.result?.message || '获取小组失败'
        console.error('[测试页] getMyGroups 返回非 success:', msg)
        this.setData({ loading: false, errorMsg: msg })
        wx.showToast({ title: msg, icon: 'none' })
      }
    } catch (err) {
      console.error('[测试页] 调用 getMyGroups 失败:', err)
      this.setData({ loading: false, errorMsg: '网络错误，请下拉刷新重试' })
      wx.showToast({ title: '获取小组失败', icon: 'none' })
    }
  },

  /**
   * 模拟缺勤 - 直接触发该小组的惩罚
   */
  onSimulateMiss(e) {
    const { groupId } = e.currentTarget.dataset
    const group = this.data.groups.find((g) => g.groupId === groupId)
    if (!group) return

    if (group.punishMode !== 'dare') {
      wx.showModal({
        title: '无法触发',
        content: `小组「${group.name}」的惩罚模式是「${group.modeText}」（原始值: ${group.rawPunishMode}），仅大冒险模式支持弹轮盘测试。`,
        showCancel: false
      })
      return
    }

    if (!group.adventureList || group.adventureList.length === 0) {
      wx.showModal({
        title: '无法触发',
        content: `小组「${group.name}」未设置大冒险任务库（adventureList 为空）。`,
        showCancel: false
      })
      return
    }

    const today = this.getTodayDate()
    console.log(`[测试页] 模拟缺勤 → 小组: ${group.name}, 原始模式: ${group.rawPunishMode}`)

    this.setData({
      showWheel: true,
      wheelMissDate: today,
      wheelHabitName: '打卡',
      wheelHabitId: '',
      wheelGroupId: group.groupId,
      wheelGroupName: group.name,
      wheelAdventureList: group.adventureList
    })
  },

  /**
   * 轮盘完成回调 - 调用正式的 createDarePunishment 云函数生成惩罚记录
   */
  async onWheelComplete(e) {
    console.log('[测试页] 轮盘完成:', e.detail)
    const { selectedPunish, missDate, habitId, groupId } = e.detail
    if (!selectedPunish) {
      console.error('轮盘没有选中项')
      return
    }

    try {
      const result = await wx.cloud.callFunction({
        name: 'createDarePunishment',
        data: {
          groupId: groupId,
          habitId: habitId,
          missDate: missDate,
          dareContent: selectedPunish.name || selectedPunish.content
        }
      })

      if (result.result && result.result.success) {
        wx.showToast({
          title: `惩罚：${selectedPunish.name || selectedPunish.content}`,
          icon: 'success',
          duration: 2000
        })
      } else {
        wx.showToast({
          title: result.result?.message || '保存失败',
          icon: 'none'
        })
      }
    } catch (err) {
      console.error('[测试页] 保存惩罚失败:', err)
      wx.showToast({ title: '保存失败', icon: 'none' })
    }
  },

  /**
   * 关闭轮盘
   */
  onWheelClose() {
    console.log('[测试页] 关闭轮盘')
    this.setData({
      showWheel: false,
      wheelMissDate: '',
      wheelHabitName: '',
      wheelHabitId: '',
      wheelGroupId: '',
      wheelGroupName: '',
      wheelAdventureList: []
    })
  },

  /**
   * 跳转到"我的惩罚"页
   */
  onGoMyPunishments() {
    wx.navigateTo({ url: '/pages/punish-list/index' })
  },

  getTodayDate() {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
})
