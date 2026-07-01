const fmt = require('../../utils/format.js')

const CHECKIN_TYPE_LABEL = {
  photo: '拍照打卡',
  text: '文字打卡',
  button: '按钮打卡'
}

async function resolveCloudImageUrls(fileIds) {
  const cloudIds = [...new Set(fileIds.filter((id) => id && id.startsWith('cloud://')))]
  const urlMap = {}
  if (cloudIds.length === 0) return urlMap

  try {
    const res = await wx.cloud.getTempFileURL({ fileList: cloudIds })
    ;(res.fileList || []).forEach((item) => {
      if (item.fileID && item.tempFileURL) {
        urlMap[item.fileID] = item.tempFileURL
      }
    })
  } catch (err) {
    console.error('获取打卡图片临时链接失败', err)
  }
  return urlMap
}

Page({
  data: {
    currentTab: 'checkin',
    isLeader: false,
    groupId: '',
    focusCheckinId: '',
    focusSupervisionId: '',
    focusPunishmentId: '',  // 新增：跳转时传入的惩罚ID
    pendingList: [],
    joinApplications: [],
    punishPendingList: [],
    punishmentsToReview: [],  // 待审核的惩罚列表
    myReviewHistory: [],
    processedApplications: [],  // 已处理的加入申请
    pendingCount: 0,
    punishPendingCount: 0,
    showRejectModal: false,
    rejectTargetId: null,
    rejectType: '',
    rejectReason: '',
    previewVisible: false,
    previewUrl: ''
  },

  onLoad(options) {
    const groupId = options.groupId || ''
    const focusCheckinId = options.checkinId || ''
    const focusSupervisionId = options.supervisionId || ''
    const focusPunishmentId = options.punishmentId || ''  // 新增：接收惩罚ID
    const tab = options.tab || 'checkin'
    this.setData({
      groupId,
      focusCheckinId,
      focusSupervisionId,
      focusPunishmentId,  // 新增：保存惩罚ID
      currentTab: tab
    })

    // 注册事件监听：修改昵称/头像后刷新审核列表（审核显示成员昵称）
    const app = getApp()
    this._onUserDataChanged = () => {
      this.loadReviewData()
    }
    app.on('userDataChanged', this._onUserDataChanged)
    this._onGroupDataChanged = () => {
      this.loadReviewData()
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
    this.loadReviewData()
  },

  async loadReviewData() {
    wx.showLoading({ title: '加载中...', mask: true })
    try {
      await Promise.all([
        this.loadPendingSupervisions(),
        this.loadLeaderData()
      ])
      this.calculatePendingCount()
    } catch (err) {
      console.error('加载审核数据失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  async loadPendingSupervisions() {
    const { groupId, focusCheckinId, focusSupervisionId } = this.data
    const res = await wx.cloud.callFunction({
      name: 'getPendingSupervisions',
      data: {
        groupId: groupId || '',
        supervisionId: focusSupervisionId || ''
      }
    })

    if (!res.result?.success) {
      this.setData({ pendingList: [] })
      wx.showToast({
        title: res.result?.message || '加载待审核失败',
        icon: 'none'
      })
      return
    }

    let tasks = res.result.tasks || []
    if (focusSupervisionId) {
      const focused = tasks.filter(
        (t) => String(t.supervisionId) === String(focusSupervisionId)
      )
      // 若 ID 对不上，仍展示全部待审核，避免从消息跳转后列表为空
      if (focused.length > 0) tasks = focused
    } else if (focusCheckinId) {
      const focused = tasks.filter((t) => String(t.checkinId) === String(focusCheckinId))
      if (focused.length > 0) tasks = focused
    }

    // 获取所有图片的临时URL
    const fileIds = tasks.map((t) => t.imageFileId).filter((id) => id)
    const imageUrlMap = await resolveCloudImageUrls(fileIds)

    const pendingList = tasks.map((task) => {
      const fileId = task.imageFileId || ''
      // 优先使用转换后的临时URL，如果没有则不显示图片（避免cloud://被当作本地路径）
      const tempUrl = imageUrlMap[fileId]
      const imageUrl = (tempUrl && tempUrl.startsWith('http')) ? tempUrl : ''
      return {
        id: task.supervisionId,
        supervisionId: task.supervisionId,
        checkinId: task.checkinId,
        groupId: task.groupId,
        type: 'checkin',
        checkin: {
          nickname: task.targetNickName || '组员',
          habitName: CHECKIN_TYPE_LABEL[task.checkinType] || '打卡',
          checkinTime: fmt.formatRelativeTime(task.createdAt),
          checkinType: task.checkinType,
          textContent: task.textContent || '',
          imageUrl  // 只有有效的http URL才会设置
        }
      }
    })

    this.setData({ pendingList })
  },

  async loadLeaderData() {
    const groupsRes = await wx.cloud.callFunction({ name: 'getMyGroups', data: {} })
    const leaderGroups = (groupsRes.result?.groups || []).filter((g) => g.role === 'leader')
    const isLeader = leaderGroups.length > 0
    this.setData({ isLeader })

    if (!isLeader) return

    const targetGroupIds = this.data.groupId
      ? [this.data.groupId]
      : leaderGroups.map((g) => g.groupId)

    const joinApplications = []
    const punishPendingList = []

    for (const gid of targetGroupIds) {
      try {
        const reviewRes = await wx.cloud.callFunction({
          name: 'getPendingReviews',
          data: { groupId: gid }
        })
        if (reviewRes.result?.success) {
          (reviewRes.result.data?.applications || []).forEach((app) => {
            joinApplications.push({
              id: `${gid}_${app.applicantOpenid}`,
              groupId: gid,
              applicantOpenid: app.applicantOpenid,
              type: 'join',
              applicant: {
                nickname: app.applicantName || '新用户',
                applyTime: fmt.formatRelativeTime(app.applyTime),
                message: app.message || '申请加入小组'
              }
            })
          })
        }
      } catch (err) {
        console.error('加载加入申请失败', gid, err)
      }
    }

    this.setData({ joinApplications, punishPendingList })

    // 加载待审核的惩罚（组长视角）
    const punishmentsToReview = []
    const { focusPunishmentId } = this.data  // 新增：获取跳转时传入的惩罚ID
    
    for (const gid of targetGroupIds) {
      try {
        const punishRes = await wx.cloud.callFunction({
          name: 'getPendingPunishmentReviews',
          data: { groupId: gid }
        })
        if (punishRes.result?.success) {
          const items = punishRes.result.data?.punishments || []
          
          // 如果传入了具体的惩罚ID，只加载该惩罚
          let filteredItems = items
          if (focusPunishmentId) {
            filteredItems = items.filter(p => (p.id || p.punishmentId) === focusPunishmentId)
          }
          
          // 获取图片临时链接
          const allCloudIds = []
          filteredItems.forEach((p) => {
            ;(p.proofImages || []).forEach((id) => {
              if (id && id.startsWith('cloud://')) allCloudIds.push(id)
            })
          })
          const urlMap = await resolveCloudImageUrls(allCloudIds)

          filteredItems.forEach((p) => {
            // 只使用有效http URL，避免cloud://被当作本地路径
            const imageUrls = (p.proofImages || [])
              .map((id) => {
                const tempUrl = urlMap[id]
                return (tempUrl && tempUrl.startsWith('http')) ? tempUrl : ''
              })
              .filter((url) => url)
            punishmentsToReview.push({
              id: p.id || p.punishmentId,
              groupId: gid,
              type: 'punishment',
              punishmentId: p.id || p.punishmentId,
              submitterOpenid: p.submitterOpenid,
              dareContent: p.dareContent || '完成惩罚任务',
              submitterName: p.submitterName || '组员',
              submitterAvatar: p.submitterAvatar || '👤',
              proofImages: imageUrls,
              proofText: p.proofText || '',
              submitTime: p.submitTimeDisplay || p.submitTime || ''
            })
          })
        }
      } catch (err) {
        console.error('加载惩罚待审核失败', gid, err)
      }
    }
    this.setData({ punishmentsToReview })
  },

  /**
   * 从云端加载已处理的加入申请（approved / rejected）
   * 切换到"已处理"Tab 时调用
   */
  async loadProcessedReviews() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'getProcessedReviews',
        data: this.data.groupId ? { groupId: this.data.groupId } : {}
      })
      if (res.result?.success) {
        this.setData({
          processedApplications: res.result.data?.applications || []
        })
      }
    } catch (err) {
      console.error('加载已处理申请失败', err)
    }
  },

  calculatePendingCount() {
    const { pendingList, joinApplications, isLeader, punishmentsToReview } = this.data
    let count = pendingList.length
    if (isLeader) count += joinApplications.length
    this.setData({
      pendingCount: count,
      punishPendingCount: punishmentsToReview.length
    })
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    this.setData({ currentTab: tab })
    // 切换到"已处理"时从云端加载已审核申请
    if (tab === 'done') {
      this.loadProcessedReviews()
    }
  },

  goToHistory() {
    this.setData({ currentTab: 'done' })
    this.loadProcessedReviews()
  },

  previewImage(e) {
    const url = e.currentTarget.dataset.url
    if (!url) return
    this.setData({ previewVisible: true, previewUrl: url })
  },

  closePreview() {
    this.setData({ previewVisible: false, previewUrl: '' })
  },

  onApprove(e) {
    const id = e.currentTarget.dataset.id
    const type = e.currentTarget.dataset.type
    const groupId = e.currentTarget.dataset.groupId
    const applicantOpenid = e.currentTarget.dataset.applicantOpenid

    wx.showModal({
      title: '确认通过',
      content: '确认通过此审核？',
      confirmColor: '#22c55e',
      success: (res) => {
        if (res.confirm) this.doApprove(id, type, { groupId, applicantOpenid })
      }
    })
  },

  async doApprove(id, type, extra = {}) {
    // 防御：检查 id 是否有效
    if (!id || id === 'undefined' || id === 'null') {
      wx.showToast({ title: '记录无效，请刷新重试', icon: 'none' })
      return
    }

    wx.showLoading({ title: '处理中...', mask: true })
    try {
      if (type === 'checkin') {
        const res = await wx.cloud.callFunction({
          name: 'submitSupervision',
          data: { supervisionId: id, judgment: 'pass' }
        })
        if (!res.result?.success) {
          wx.showToast({ title: res.result?.message || '提交失败', icon: 'none' })
          return
        }
        wx.showToast({ title: '审核通过', icon: 'success' })
        // 立即从待审核列表移除，加入已审核历史
        const pendingItem = this.data.pendingList.find((p) => p.id === id)
        if (pendingItem) {
          const historyItem = {
            id: 'rev_' + id,
            targetNickname: pendingItem.checkin?.nickname || '组员',
            reviewTime: new Date().toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
            result: '通过',
            reviewType: 'checkin',
            habitName: pendingItem.checkin?.habitName || '打卡'
          }
          this.setData({
            pendingList: this.data.pendingList.filter((p) => p.id !== id),
            myReviewHistory: [historyItem, ...this.data.myReviewHistory]
          })
        }
        // 标记相关消息为已读
        await this.markRelatedMessageRead(id, 'supervision')
        // 延迟调用 loadReviewData，确保本地状态已更新
        setTimeout(async () => {
          await this.loadReviewData()
        }, 100)
        return
      }

      if (type === 'join') {
        const res = await wx.cloud.callFunction({
          name: 'approveJoinRequest',
          data: { groupId: extra.groupId, applicantOpenid: extra.applicantOpenid }
        })
        if (!res.result?.success) {
          wx.showToast({ title: res.result?.message || '操作失败', icon: 'none' })
          return
        }
        wx.showToast({ title: '已通过申请', icon: 'success' })
        // ✅ 立即从待处理列表移除，加入已处理列表（使用平级字段，避免 WXML 嵌套访问）
        const appItem = this.data.joinApplications.find((a) => a.id === id)
        if (appItem) {
          const processedItem = {
            id: appItem.id,
            groupId: appItem.groupId,
            applicantOpenid: appItem.applicantOpenid,
            applicantName: (appItem.applicant && appItem.applicant.nickname) || '新用户',
            applyTime: (appItem.applicant && appItem.applicant.applyTime) || '',
            status: 'approved',
            result: '通过',
            reviewTime: new Date().toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' })
          }
          this.setData({
            joinApplications: this.data.joinApplications.filter((a) => a.id !== id),
            processedApplications: [processedItem, ...this.data.processedApplications]
          })
        }
        // 标记相关消息为已读
        await this.markRelatedMessageRead(id, 'join_request')
        // 延迟调用 loadReviewData
        setTimeout(async () => {
          await this.loadReviewData()
        }, 100)
        return
      }

      if (type === 'punishment') {
        await this.doApprovePunishment(id)
        return
      }

      wx.showToast({ title: '该类型审核暂未接入', icon: 'none' })
    } catch (err) {
      console.error('审核通过失败', err)
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /**
   * 标记相关消息为已读
   * @param {string} relatedId - 关联的审核记录ID（supervisionId/punishmentId/joinRequestId）
   * @param {string} messageType - 消息类型
   */
  async markRelatedMessageRead(relatedId, messageType) {
    try {
      // 获取相关消息（可能有多个）
      const msgRes = await wx.cloud.callFunction({ name: 'getMessages', data: { limit: 100 } })
      if (msgRes.result?.success) {
        const messages = msgRes.result.messages || []
        // 找到匹配的未读消息
        const relatedMessages = messages.filter(msg => 
          !msg.read && 
          msg.relatedId === relatedId && 
          (messageType ? msg.type === messageType : true)
        )
        // 批量标记为已读
        for (const msg of relatedMessages) {
          await wx.cloud.callFunction({ name: 'markMessageRead', data: { messageId: msg._id } })
        }
      }
    } catch (err) {
      console.error('标记消息已读失败', err)
    }
  },
  async doApprovePunishment(punishmentId) {
    // 防御：检查 punishmentId 是否有效
    if (!punishmentId || punishmentId === 'undefined' || punishmentId === 'null') {
      wx.showToast({ title: '惩罚记录无效，请刷新重试', icon: 'none' })
      return
    }

    wx.showLoading({ title: '处理中...', mask: true })
    try {
      const res = await wx.cloud.callFunction({
        name: 'reviewPunishment',
        data: { punishmentId, judgment: 'pass' }
      })
      if (!res.result?.success) {
        wx.showToast({ title: res.result?.message || '操作失败', icon: 'none' })
        return
      }
      wx.showToast({ title: '已通过审核', icon: 'success' })
      // 立即从列表移除
      const punishmentsToReview = this.data.punishmentsToReview.filter((p) => p.punishmentId !== punishmentId)
      this.setData({ punishmentsToReview })
      // 标记相关消息为已读
      await this.markRelatedMessageRead(punishmentId, 'punishment_submitted')
      // 延迟刷新云端数据确保同步
      setTimeout(async () => {
        await this.loadReviewData()
      }, 100)
    } catch (err) {
      console.error('审核惩罚失败', err)
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /**
   * 审核惩罚证明 - 拒绝
   */
  async doRejectPunishment(punishmentId, rejectReason) {
    // 防御：检查 punishmentId 是否有效
    if (!punishmentId || punishmentId === 'undefined' || punishmentId === 'null') {
      wx.showToast({ title: '惩罚记录无效，请刷新重试', icon: 'none' })
      return
    }

    wx.showLoading({ title: '处理中...', mask: true })
    try {
      const res = await wx.cloud.callFunction({
        name: 'reviewPunishment',
        data: { punishmentId, judgment: 'reject', rejectReason }
      })
      if (!res.result?.success) {
        wx.showToast({ title: res.result?.message || '操作失败', icon: 'none' })
        return
      }
      wx.showToast({ title: '已拒绝', icon: 'success' })
      // 立即从列表移除
      const punishmentsToReview = this.data.punishmentsToReview.filter((p) => p.punishmentId !== punishmentId)
      this.setData({ punishmentsToReview })
      // 标记相关消息为已读
      await this.markRelatedMessageRead(punishmentId, 'punishment_submitted')
      // 延迟刷新云端数据确保同步
      setTimeout(async () => {
        await this.loadReviewData()
      }, 100)
    } catch (err) {
      console.error('审核惩罚失败', err)
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  onReject(e) {
    const id = e.currentTarget.dataset.id
    const type = e.currentTarget.dataset.type
    const groupId = e.currentTarget.dataset.groupId
    const applicantOpenid = e.currentTarget.dataset.applicantOpenid
    this.setData({
      showRejectModal: true,
      rejectTargetId: id,
      rejectType: type,
      rejectGroupId: groupId,
      rejectApplicantOpenid: applicantOpenid,
      rejectReason: ''
    })
  },

  closeRejectModal() {
    this.setData({
      showRejectModal: false,
      rejectTargetId: null,
      rejectType: '',
      rejectGroupId: '',
      rejectApplicantOpenid: '',
      rejectReason: ''
    })
  },

  onRejectReasonInput(e) {
    this.setData({ rejectReason: e.detail.value })
  },

  async confirmReject() {
    const {
      rejectTargetId,
      rejectType,
      rejectReason,
      rejectGroupId,
      rejectApplicantOpenid
    } = this.data

    if (!rejectReason.trim()) {
      wx.showToast({ title: '请填写不通过理由', icon: 'none' })
      return
    }

    wx.showLoading({ title: '处理中...', mask: true })
    try {
      if (rejectType === 'checkin') {
        // 防御：检查 ID 是否有效
        if (!rejectTargetId || rejectTargetId === 'undefined' || rejectTargetId === 'null') {
          wx.showToast({ title: '记录无效，请刷新重试', icon: 'none' })
          return
        }
        const res = await wx.cloud.callFunction({
          name: 'submitSupervision',
          data: {
            supervisionId: rejectTargetId,
            judgment: 'fail',
            comment: rejectReason.trim()
          }
        })
        if (!res.result?.success) {
          wx.showToast({ title: res.result?.message || '提交失败', icon: 'none' })
          return
        }
        wx.showToast({ title: '已标记不通过', icon: 'none' })
        this.closeRejectModal()
        // 立即从待审核列表移除，加入已审核历史
        const pendingItem = this.data.pendingList.find((p) => p.id === rejectTargetId)
        if (pendingItem) {
          const historyItem = {
            id: 'rev_' + rejectTargetId,
            targetNickname: pendingItem.checkin?.nickname || '组员',
            reviewTime: new Date().toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
            result: '拒绝',
            reviewType: 'checkin',
            habitName: pendingItem.checkin?.habitName || '打卡'
          }
          this.setData({
            pendingList: this.data.pendingList.filter((p) => p.id !== rejectTargetId),
            myReviewHistory: [historyItem, ...this.data.myReviewHistory]
          })
        }
        // 标记相关消息为已读
        await this.markRelatedMessageRead(rejectTargetId, 'supervision')
        // 延迟调用 loadReviewData 确保同步
        setTimeout(async () => {
          await this.loadReviewData()
        }, 100)
        return
      }

      if (rejectType === 'join') {
        const res = await wx.cloud.callFunction({
          name: 'rejectJoinRequest',
          data: {
            groupId: rejectGroupId,
            applicantOpenid: rejectApplicantOpenid,
            reason: rejectReason.trim()
          }
        })
        if (!res.result?.success) {
          wx.showToast({ title: res.result?.message || '操作失败', icon: 'none' })
          return
        }
        wx.showToast({ title: '已拒绝申请', icon: 'none' })
        this.closeRejectModal()
        // ✅ 立即从待处理列表移除，加入已处理列表（使用平级字段，避免 WXML 嵌套访问）
        const appItem = this.data.joinApplications.find((a) => a.id === rejectTargetId)
        if (appItem) {
          const processedItem = {
            id: appItem.id,
            groupId: appItem.groupId,
            applicantOpenid: appItem.applicantOpenid,
            applicantName: (appItem.applicant && appItem.applicant.nickname) || '新用户',
            applyTime: (appItem.applicant && appItem.applicant.applyTime) || '',
            status: 'rejected',
            result: '拒绝',
            reviewTime: new Date().toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' })
          }
          this.setData({
            joinApplications: this.data.joinApplications.filter((a) => a.id !== rejectTargetId),
            processedApplications: [processedItem, ...this.data.processedApplications]
          })
        }
        // 延迟调用 loadReviewData 确保同步
        await this.markRelatedMessageRead(rejectTargetId, 'join_request')
        setTimeout(async () => {
          await this.loadReviewData()
        }, 100)
        return
      }

      if (rejectType === 'punishment') {
        await this.doRejectPunishment(rejectTargetId, rejectReason.trim())
        this.closeRejectModal()
        return
      }

      wx.showToast({ title: '该类型审核暂未接入', icon: 'none' })
    } catch (err) {
      console.error('审核驳回失败', err)
      wx.showToast({ title: '操作失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  goBack() {
    wx.navigateBack()
  }
})
