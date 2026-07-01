const fmt = require('../../utils/format.js')

const CHECKIN_TYPE_LABELS = {
  photo: '拍照打卡',
  text: '文字打卡',
  button: '按钮打卡'
}

Page({
  data: {
    formData: {
      groupName: '',
      description: '',
      avatar: '',
      joinType: 'public',
      punishmentMode: 'dare',
      donationAmount: 10,
      checkinConfig: null
    },
    showHabitModal: false,
    newHabit: {
      name: '',
      type: 'button',
      timeRange: '6:00-23:59',
      textMinLength: 20,
      requirement: ''
    },
    canSubmit: false
  },

  onLoad() {
    this.checkFormValid()
  },

  chooseAvatar() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        this.setData({ 'formData.avatar': res.tempFiles[0].tempFilePath })
      }
    })
  },

  onNameInput(e) {
    this.setData({ 'formData.groupName': e.detail.value }, () => this.checkFormValid())
  },

  onDescInput(e) {
    this.setData({ 'formData.description': e.detail.value }, () => this.checkFormValid())
  },

  selectJoinType(e) {
    this.setData({ 'formData.joinType': e.currentTarget.dataset.type })
  },

  selectPunishmentMode(e) {
    this.setData({ 'formData.punishmentMode': e.currentTarget.dataset.mode })
  },

  onDonationInput(e) {
    this.setData({ 'formData.donationAmount': parseFloat(e.detail.value) || 0 })
  },

  showAddHabitModal() {
    const existing = this.data.formData.checkinConfig
    this.setData({
      showHabitModal: true,
      newHabit: existing ? { ...existing } : {
        name: '',
        type: 'button',
        timeRange: '6:00-23:59',
        textMinLength: 20,
        requirement: ''
      }
    })
  },

  closeHabitModal() {
    this.setData({ showHabitModal: false })
  },

  selectHabitType(e) {
    this.setData({ 'newHabit.type': e.currentTarget.dataset.type })
  },

  onHabitNameInput(e) {
    this.setData({ 'newHabit.name': e.detail.value })
  },

  onTimeRangeInput(e) {
    this.setData({ 'newHabit.timeRange': e.detail.value })
  },

  onTextMinLengthInput(e) {
    this.setData({ 'newHabit.textMinLength': parseInt(e.detail.value, 10) || 20 })
  },

  onRequirementInput(e) {
    this.setData({ 'newHabit.requirement': e.detail.value.slice(0, 200) })
  },

  parseTimeRange(timeRange) {
    const parts = String(timeRange || '6:00-23:59').split('-')
    return {
      start: (parts[0] || '06:00').trim(),
      end: (parts[1] || '23:59').trim()
    }
  },

  confirmHabit() {
    const { newHabit } = this.data

    if (!newHabit.name.trim()) {
      wx.showToast({ title: '请输入习惯名称', icon: 'none' })
      return
    }
    if (!newHabit.timeRange.trim()) {
      wx.showToast({ title: '请输入打卡时段', icon: 'none' })
      return
    }
    if (!/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(newHabit.timeRange.trim())) {
      wx.showToast({ title: '时段格式如 6:00-8:00', icon: 'none' })
      return
    }
    if (newHabit.type === 'text') {
      const minLen = parseInt(newHabit.textMinLength, 10) || 0
      if (minLen < 5) {
        wx.showToast({ title: '文字至少 5 字', icon: 'none' })
        return
      }
    }

    const checkinConfig = {
      name: newHabit.name.trim(),
      type: newHabit.type,
      timeRange: newHabit.timeRange.trim(),
      textMinLength: newHabit.type === 'text' ? (parseInt(newHabit.textMinLength, 10) || 20) : 0,
      requirement: (newHabit.requirement || '').trim(),
      typeLabel: CHECKIN_TYPE_LABELS[newHabit.type]
    }

    this.setData({
      'formData.checkinConfig': checkinConfig,
      showHabitModal: false
    }, () => this.checkFormValid())
  },

  deleteHabit() {
    wx.showModal({
      title: '确认删除',
      content: '确定要删除打卡方式吗？',
      success: (res) => {
        if (res.confirm) {
          this.setData({ 'formData.checkinConfig': null }, () => this.checkFormValid())
        }
      }
    })
  },

  checkFormValid() {
    const { formData } = this.data
    const canSubmit = formData.groupName.trim().length > 0 &&
      formData.description.trim().length > 0 &&
      !!formData.checkinConfig
    this.setData({ canSubmit })
  },

  onNavCreate() {
    this.submitForm()
  },

  onCreate() {
    this.submitForm()
  },

  buildCheckinPayload(checkinConfig) {
    const payload = {
      checkinType: checkinConfig.type,
      checkinTimeRange: this.parseTimeRange(checkinConfig.timeRange)
    }
    if (checkinConfig.type === 'text') {
      payload.textCheckinMinLength = checkinConfig.textMinLength || 20
    }
    if (checkinConfig.name) {
      payload.tags = [checkinConfig.name]
    }
    if (checkinConfig.requirement) {
      payload.checkinRequirement = checkinConfig.requirement
    }
    return payload
  },

  async submitForm() {
    if (!this.data.canSubmit) return

    const { formData } = this.data
    const { checkinConfig } = formData

    if (formData.groupName.trim().length > 20) {
      wx.showToast({ title: '小组名称最多20字', icon: 'none' })
      return
    }
    if (formData.description.trim().length > 100) {
      wx.showToast({ title: '小组简介最多100字', icon: 'none' })
      return
    }

    wx.showLoading({ title: '创建中...' })

    try {
      const res = await wx.cloud.callFunction({
        name: 'createGroup',
        data: {
          name: formData.groupName.trim(),
          description: formData.description.trim(),
          isPublic: formData.joinType === 'public',
          punishMode: fmt.mapPunishModeFromUi(formData.punishmentMode),
          ...this.buildCheckinPayload(checkinConfig)
        }
      })

      wx.hideLoading()
      if (res.result?.success) {
        const groupId = res.result.groupId
        wx.setStorageSync('currentGroupId', groupId)
        wx.showToast({ title: '创建成功', icon: 'success' })
        setTimeout(() => {
          wx.navigateTo({ url: `/pages/group-detail/index?groupId=${groupId}` })
        }, 1500)
      } else {
        wx.showToast({ title: res.result?.message || '创建失败', icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '创建失败', icon: 'none' })
    }
  },

  goBack() {
    wx.navigateBack()
  }
})
