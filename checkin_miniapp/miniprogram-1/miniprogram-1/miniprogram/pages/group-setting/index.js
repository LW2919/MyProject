// pages/group-setting/index.js
const fmt = require('../../utils/format.js')

// 默认大冒险任务库（数据库或本地存储都为空时使用）
const DEFAULT_DARE_TASKS = [
  '在群里发一张搞怪自拍',
  '做20个俯卧撑并拍照',
  '用方言朗读一段文字发语音',
  '请组员喝一杯奶茶',
  '发一条公开朋友圈夸组员',
  '做30秒平板支撑并录视频',
  '写一首打油诗赞美小组',
  '更换头像24小时',
  '学一种动物叫并发语音',
  '向一位陌生人说一句早安'
]

// 本地存储的 key（按小组隔离）
function getStorageKey(groupId) {
  return `dareTasks_${groupId}`
}

Page({
  data: {
    groupId: '',
    groupSetting: {
      name: '',
      description: '',
      witherThreshold: 80,
      joinType: 'public',
      punishmentMode: 'dare',
      dareTasks: [],
      donationAmount: 10
    },
    originalSetting: null,
    hasChanged: false,
    descLength: 0,
    descMax: 100,
    nameMax: 20,
    showAddTask: false,
    newTaskText: '',
    witherDays: 7,
    loading: true,
    // 树木图鉴相关
    currentTreeImage: '/images/trees/oak/stage-0.png',
    currentTreeName: '橡树',
    treeStatusText: '成长中',
    treeEnergy: 0
  },

  onLoad(options) {
    if (options.groupId) {
      this.setData({ groupId: options.groupId })
      this.loadGroupSetting()
    }
  },

  /**
   * 加载小组设置：
   *  1. 调用 getGroupData 云函数读取基础设置和 adventureList
   *  2. 若 adventureList 为空，再尝试从本地存储读取
   *  3. 若还是空，使用 DEFAULT_DARE_TASKS 作为默认
   */
  async loadGroupSetting() {
    wx.showLoading({ title: '加载中...' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: { groupId: this.data.groupId }
      })

      if (res.result?.success) {
        const info = res.result

        // 1) 从云端获取 adventureList，兼容字符串数组 & 对象数组两种格式
        let dareTasks = []
        if (Array.isArray(info.adventureList) && info.adventureList.length > 0) {
          dareTasks = info.adventureList.map((it) => {
            if (typeof it === 'string') return it.trim()
            if (it && typeof it === 'object') return (it.name || it.content || '').trim()
            return ''
          }).filter(Boolean)
        }

        // 2) 如果云端没有任何任务，再从本地存储读取（保留用户的本地修改）
        if (dareTasks.length === 0) {
          try {
            const local = wx.getStorageSync(getStorageKey(this.data.groupId))
            if (Array.isArray(local) && local.length > 0) {
              dareTasks = local.filter((it) => typeof it === 'string' && it.trim()).map((it) => it.trim())
            }
          } catch (e) {
            console.warn('读取本地任务库失败', e)
          }
        }

        // 3) 如果还是空，使用默认任务库（给用户一个可起步的列表）
        if (dareTasks.length === 0) {
          dareTasks = [...DEFAULT_DARE_TASKS]
        }

        const setting = {
          name: info.groupName || '',
          description: info.description || '',
          witherThreshold: info.witherThreshold || 80,
          joinType: info.isPublic ? 'public' : 'invite',
          punishmentMode: fmt.mapPunishModeToUi(info.punishMode),
          dareTasks,
          donationAmount: 10
        }

        // 树木信息
        const treeType = info.currentTreeType || 'oak'
        const treeName = fmt.getTreeNameByType(treeType) || '橡树'
        const currentTreeImage = fmt.getTreeImagePath(treeType, info.treeLevel || 0)
        const treeStatusText = info.treeStatus === 'mature' ? '已成熟' : info.treeStatus === 'withered' ? '已枯萎' : '成长中'

        this.setData({
          groupSetting: setting,
          descLength: setting.description.length,
          originalSetting: JSON.parse(JSON.stringify(setting)),
          hasChanged: false,
          loading: false,
          currentTreeImage,
          currentTreeName: treeName,
          treeStatusText,
          treeEnergy: info.totalEnergy || 0
        })
      } else {
        wx.showToast({ title: res.result?.message || '加载失败', icon: 'none' })
        this.setData({ loading: false })
      }
    } catch (err) {
      console.error('加载小组设置失败', err)
      this.setData({ loading: false })
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    wx.hideLoading()
  },

  /**
   * 立即持久化当前 dareTasks 到本地存储
   * 每次增删时都调用一次，保证退出/重进不丢失
   */
  saveDareTasksToLocal() {
    try {
      wx.setStorageSync(
        getStorageKey(this.data.groupId),
        this.data.groupSetting.dareTasks || []
      )
      console.log('[group-setting] 本地任务库已保存',
        (this.data.groupSetting.dareTasks || []).length, '项')
    } catch (e) {
      console.error('本地存储任务库失败', e)
    }
  },

  /**
   * 将 dareTasks 写入云端（调用 updateGroupInfo 云函数）
   * 作为独立的「保存任务库」按钮入口；也会在主 onSave 中一并调用
   */
  async saveDareTasksToCloud() {
    try {
      const payload = {
        groupId: this.data.groupId,
        // 只传 adventureList 一个字段；其他字段 undefined 会被云函数跳过
        adventureList: this.data.groupSetting.dareTasks || []
      }

      // 预留：如果后端尚未部署支持 adventureList 的 updateGroupInfo，
      // 这里也能正常执行，只是云端不会写入（前端本地存储仍是有效的）
      const res = await wx.cloud.callFunction({
        name: 'updateGroupInfo',
        data: payload
      })

      if (res.result?.success) {
        return true
      }
      console.warn('[group-setting] 云端保存任务库失败:', res.result?.message)
      return false
    } catch (err) {
      console.error('[group-setting] 云端保存任务库异常:', err)
      return false
    }
  },

  /**
   * 比较两组设置是否发生变化（用于主保存按钮判断）
   */
  checkChanges() {
    const current = JSON.stringify(this.data.groupSetting)
    const original = JSON.stringify(this.data.originalSetting)
    this.setData({ hasChanged: current !== original })
  },

  onBack() {
    wx.navigateBack({ delta: 1 })
  },

  /**
   * 主保存按钮：保存所有设置 + 同步任务库
   */
  async onSave() {
    if (!this.data.hasChanged) {
      wx.showToast({ title: '没有修改', icon: 'none' })
      return
    }

    const { groupSetting, groupId } = this.data
    wx.showModal({
      title: '确认保存',
      content: '确定要保存这些设置吗？（任务库将同时保存到云端）',
      success: async (res) => {
        if (!res.confirm) return

        wx.showLoading({ title: '保存中...' })
        try {
          const saveRes = await wx.cloud.callFunction({
            name: 'updateGroupInfo',
            data: {
              groupId,
              name: groupSetting.name,
              description: groupSetting.description,
              punishMode: fmt.mapPunishModeFromUi(groupSetting.punishmentMode),
              witherThreshold: groupSetting.witherThreshold,
              isPublic: groupSetting.joinType === 'public',
              // 新增：把当前任务库一起写到云端
              adventureList: groupSetting.dareTasks || []
            }
          })

          wx.hideLoading()
          if (saveRes.result?.success) {
            // 同步到本地存储
            this.saveDareTasksToLocal()
            // 清理全局缓存（旧数据已过期），通知其他页面刷新
            getApp().clearGroupCache(this.data.groupId)
            getApp().emit('groupDataChanged', {
              groupId: this.data.groupId,
              source: 'saveGroupSetting'
            })
            // 更新 originalSetting，避免二次提示"已修改"
            this.setData({
              originalSetting: JSON.parse(JSON.stringify(this.data.groupSetting)),
              hasChanged: false
            })
            wx.showToast({ title: '保存成功', icon: 'success' })
            setTimeout(() => wx.navigateBack(), 1500)
          } else {
            wx.showToast({
              title: saveRes.result?.message || '保存失败',
              icon: 'none'
            })
          }
        } catch (err) {
          wx.hideLoading()
          console.error('保存设置失败', err)
          wx.showToast({ title: '保存失败', icon: 'none' })
        }
      }
    })
  },

  /**
   * 专用按钮：只保存大冒险任务库（不动其他设置）
   */
  async onSaveTaskLibrary() {
    const tasks = this.data.groupSetting.dareTasks || []
    if (tasks.length === 0) {
      wx.showModal({
        title: '任务库为空',
        content: '确定要清空任务库吗？清空后将使用默认任务',
        success: async (res) => {
          if (!res.confirm) return
          await this._doSaveTaskLibrary([...DEFAULT_DARE_TASKS])
        }
      })
      return
    }

    wx.showLoading({ title: '保存任务库...' })
    await this._doSaveTaskLibrary(tasks)
    wx.hideLoading()
  },

  async _doSaveTaskLibrary(finalTasks) {
    this.setData({ 'groupSetting.dareTasks': finalTasks })
    // 先本地：即时生效
    this.saveDareTasksToLocal()
    // 再云端：跨设备同步
    const ok = await this.saveDareTasksToCloud()
    if (ok) {
      getApp().clearGroupCache(this.data.groupId)
      getApp().emit('groupDataChanged', {
        groupId: this.data.groupId,
        source: 'saveTaskLibrary'
      })
    }
    wx.showToast({
      title: ok ? '任务库已保存' : '本地已保存，云端未同步',
      icon: 'none'
    })
    this.checkChanges()
  },

  onNameInput(e) {
    const value = e.detail.value.slice(0, this.data.nameMax)
    this.setData({ 'groupSetting.name': value })
    this.checkChanges()
  },

  onDescInput(e) {
    const value = e.detail.value.slice(0, this.data.descMax)
    this.setData({
      'groupSetting.description': value,
      descLength: value.length
    })
    this.checkChanges()
  },

  onThresholdChange(e) {
    this.setData({ 'groupSetting.witherThreshold': e.detail.value })
    this.checkChanges()
  },

  onJoinTypeChange(e) {
    this.setData({ 'groupSetting.joinType': e.currentTarget.dataset.type })
    this.checkChanges()
  },

  onPunishmentChange(e) {
    this.setData({ 'groupSetting.punishmentMode': e.currentTarget.dataset.mode })
    this.checkChanges()
  },

  /**
   * 跳转到树木图鉴页
   */
  onGoTreeGallery() {
    wx.navigateTo({
      url: `/pages/tree-gallery/index?groupId=${this.data.groupId}`
    })
  },

  /**
   * 删除任务：
   * 1) 从 groupSetting.dareTasks 移除
   * 2) 立即写入本地存储（避免退出/重进丢失）
   */
  onDeleteTask(e) {
    const index = e.currentTarget.dataset.index
    const dareTasks = [...this.data.groupSetting.dareTasks]
    dareTasks.splice(index, 1)
    this.setData({ 'groupSetting.dareTasks': dareTasks })
    this.saveDareTasksToLocal()
    this.checkChanges()
  },

  onShowAddTask() {
    this.setData({ showAddTask: true, newTaskText: '' })
  },

  onTaskInput(e) {
    this.setData({ newTaskText: e.detail.value })
  },

  onCancelAddTask() {
    this.setData({ showAddTask: false, newTaskText: '' })
  },

  /**
   * 新增任务：
   * 1) 追加到 groupSetting.dareTasks
   * 2) 立即写入本地存储
   */
  onConfirmAddTask() {
    const text = this.data.newTaskText.trim()
    if (!text) {
      wx.showToast({ title: '请输入任务内容', icon: 'none' })
      return
    }
    // 简单去重
    const exists = this.data.groupSetting.dareTasks.some((t) => t === text)
    if (exists) {
      wx.showToast({ title: '该任务已存在', icon: 'none' })
      return
    }

    const dareTasks = [...this.data.groupSetting.dareTasks, text]
    this.setData({
      'groupSetting.dareTasks': dareTasks,
      showAddTask: false,
      newTaskText: ''
    })
    this.saveDareTasksToLocal()
    this.checkChanges()
    wx.showToast({ title: '已添加', icon: 'success' })
  },

  /**
   * 恢复默认任务库
   */
  onResetDefaultTasks() {
    wx.showModal({
      title: '恢复默认',
      content: '将替换当前任务库为默认 10 项任务，确定吗？',
      success: (res) => {
        if (!res.confirm) return
        this.setData({ 'groupSetting.dareTasks': [...DEFAULT_DARE_TASKS] })
        this.saveDareTasksToLocal()
        this.checkChanges()
        wx.showToast({ title: '已恢复默认', icon: 'success' })
      }
    })
  },

  onDonationInput(e) {
    const value = parseInt(e.detail.value, 10) || 0
    this.setData({ 'groupSetting.donationAmount': value })
    this.checkChanges()
  },

  onDisbandGroup() {
    wx.showModal({
      title: '⚠️ 解散小组',
      content: '解散后不可恢复，所有成员将被移出，确定要解散吗？',
      confirmText: '确认解散',
      confirmColor: '#ef4444',
      success: (res) => {
        if (res.confirm) {
          wx.showToast({ title: '解散功能需部署 dismissGroup 云函数', icon: 'none' })
        }
      }
    })
  }
})
