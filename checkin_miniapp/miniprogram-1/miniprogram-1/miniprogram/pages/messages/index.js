const fmt = require('../../utils/format.js')

const PENDING_TYPES = ['supervision', 'punishment', 'join_request', 'punish_pending', 'punish_reviewing', 'punishment_submitted']

Page({
  data: {
    pendingList: [],
    notifyList: []
  },

  onLoad() {
    // 注册事件监听：修改昵称/小组数据后刷新消息列表
    const app = getApp()
    this._onUserDataChanged = () => {
      this.refreshMessages()
    }
    app.on('userDataChanged', this._onUserDataChanged)
    this._onGroupDataChanged = () => {
      this.refreshMessages()
    }
    app.on('groupDataChanged', this._onGroupDataChanged)
  },

  onUnload() {
    // 页面卸载时清理事件监听
    const app = getApp()
    if (this._onUserDataChanged) {
      app.off('userDataChanged', this._onUserDataChanged)
      this._onUserDataChanged = null
    }
    if (this._onGroupDataChanged) {
      app.off('groupDataChanged', this._onGroupDataChanged)
      this._onGroupDataChanged = null
    }
  },

  onShow() {
    this.refreshMessages()
  },

  onPullDownRefresh() {
    this.refreshMessages().finally(() => wx.stopPullDownRefresh())
  },

  async refreshMessages() {
    try {
      const [msgRes, supRes,punishRes] = await Promise.all([
        wx.cloud.callFunction({ name: 'getMessages', data: { limit: 50 } }),
        wx.cloud.callFunction({ name: 'getPendingSupervisions', data: {} }),
        wx.cloud.callFunction({ name: 'getMyPunishments', data: {} })  // 新增：获取惩罚数据
      ])

      const pendingList = []
      const notifyList = []

      if (supRes.result?.success) {
        (supRes.result.tasks || []).forEach((task) => {
          pendingList.push({
            id: task.supervisionId,
            type: 'supervision',
            icon: '📷',
            content: `【审核】${task.targetNickName} 的打卡待审核`,
            time: fmt.formatRelativeTime(task.createdAt),
            btnText: '去审核',
            action: 'review',
            groupId: task.groupId,
            checkinId: task.checkinId,
            supervisionId: task.supervisionId
          })
        })
      }

      if (msgRes.result?.success) {
        (msgRes.result.messages || []).forEach((msg) => {
          const item = {
            id: msg._id,
            type: msg.type,
            icon: fmt.getMessageIcon(msg.type),
            content: msg.title ? `${msg.title}：${msg.content}` : msg.content,
            time: fmt.formatRelativeTime(msg.createdAt),
            groupId: msg.groupId,
            relatedId: msg.relatedId,
            read: msg.read
          }
          if (PENDING_TYPES.includes(msg.type) && !msg.read) {
            let btnText = '查看'
            let action = 'notify'
            let relatedId = msg.relatedId  // 新增：获取关联的惩罚ID/申请ID
            let supervisionId = ''
            if (msg.type === 'join_request') {
              btnText = '去处理'
              action = 'joinReview'
            } else if (msg.type === 'supervision') {
              btnText = '去审核'
              action = 'review'
              supervisionId = msg.relatedId || ''
            } else if (msg.type === 'punishment_submitted' || msg.type === 'punishment') {
              btnText = '去审核'
              action = 'punishReview'
            }
            pendingList.push({
              ...item,
              btnText,
              action,
              relatedId,
              supervisionId
            })
          } else {
            notifyList.push(item)
          }
        })
      }

    // 新增：处理惩罚数据
    if (punishRes.result?.success) {
      const punishments = punishRes.result.punishments || []
      // 待完成的惩罚（pending 或 rejected）
      const unfinishedPunishments = punishments.filter(p => 
        p.status === 'pending' || p.status === 'rejected' || p.status === 'in_progress'
      )
      // 待审核的惩罚（reviewing 或 submitted）
      const reviewingPunishments = punishments.filter(p => 
        p.status === 'reviewing' || p.status === 'submitted'
      )
      
      // 添加到待处理列表
      unfinishedPunishments.forEach(p => {
        pendingList.push({
          id: p._id,
          type: 'punish_pending',
          icon: '⚠️',
          content: `有待完成的惩罚：${p.dareContent || '请完成惩罚'}`,
          time: fmt.formatRelativeTime(p.createdAt),
          btnText: '去完成',
          action: 'punishComplete',
          remainTime: p.expireTime,
          punishContent: p.dareContent,
          punishmentId: p._id
        })
      })
      
      reviewingPunishments.forEach(p => {
        pendingList.push({
          id: p._id,
          type: 'punish_reviewing',
          icon: '⏳',
          content: `惩罚待审核：${p.dareContent}`,
          time: fmt.formatRelativeTime(p.submitTime || p.createdAt),
          btnText: '查看',
          action: 'punishReview',
          punishmentId: p._id
        })
      })
    }  

      this.setData({ pendingList, notifyList })
    } catch (err) {
      console.error('加载消息失败', err)
      wx.showToast({ title: '加载消息失败', icon: 'none' })
    }
  },

  onPendingAction(e) {
    const { id, action, groupId, checkinId, punishmentId, relatedId, supervisionId } = e.currentTarget.dataset
    if (action === 'review') {
      const sid = supervisionId || relatedId || ''
      const query = [
        `groupId=${encodeURIComponent(groupId || '')}`,
        checkinId ? `checkinId=${encodeURIComponent(checkinId)}` : '',
        sid ? `supervisionId=${encodeURIComponent(sid)}` : ''
      ].filter(Boolean).join('&')
      wx.navigateTo({
        url: `/pages/review/index?${query}`
      })
      return
    }
    if (action === 'joinReview') {
      wx.navigateTo({ url: `/pages/group-detail/index?groupId=${groupId}` })
      return
    }
    // 新增：惩罚完成（用户自己的惩罚）
    if (action === 'punishComplete') {
      wx.navigateTo({
        url: `/pages/punish-list/index?id=${id || punishmentId}`
      })
      return
    }
    // 新增：惩罚审核（队长审核）- 使用 relatedId 作为惩罚ID
    if (action === 'punishReview') {
      const pid = relatedId || punishmentId || id
      wx.navigateTo({
        url: `/pages/review/index?tab=punish&punishmentId=${pid}&groupId=${groupId}`
      })
      return
    }
    this.onNotifyTap({ currentTarget: { dataset: { id } } })
  },

  onSetting() {
    wx.showToast({ title: '消息设置开发中', icon: 'none' })
  },

  onReview(e) {
    this.onPendingAction(e)
  },


  async onNotifyTap(e) {
    const msgId = e.currentTarget.dataset.id
    try {
      await wx.cloud.callFunction({ name: 'markMessageRead', data: { messageId: msgId } })
      this.refreshMessages()
    } catch (err) {
      console.error('标记已读失败', err)
    }
  }
})
