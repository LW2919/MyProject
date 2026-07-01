// pages/punish-list/index.js
// 问题4：我的惩罚列表页 - 展示待完成/待审核/已完成惩罚
Page({
  data: {
    punishmentList: [],       // 惩罚列表
    loading: true,
    activeTab: 'pending',    // pending / submitted / completed

    // 提交证明弹窗
    showSubmitModal: false,
    currentPunishId: '',
    proofImages: [],          // 证明图片临时路径
    proofText: '',            // 证明文字描述
    uploading: false,

    // 惩罚详情弹窗
    showDetailModal: false,
    detailPunish: null
  },

  onLoad(options) {
    if (options && options.tab) {
      this.setData({ activeTab: options.tab })
    }
    this.loadPunishments()
  },

  onShow() {
    this.loadPunishments()
  },

  onPullDownRefresh() {
    this.loadPunishments().then(() => wx.stopPullDownRefresh())
  },

  /**
   * 将云存储fileID转换为临时URL
   */
  async resolveCloudImageUrls(fileIds) {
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
      console.error('获取图片临时链接失败', err)
    }
    return urlMap
  },

  /**
   * 加载我的惩罚列表
   */
  async loadPunishments() {
    this.setData({ loading: true })
    try {
      const res = await wx.cloud.callFunction({
        name: 'getMyPunishments',
        data: {}
      })

      if (res.result && res.result.success) {
        const punishments = res.result.punishments || []

        // 转换云存储fileID为临时URL
        const allCloudIds = []
        punishments.forEach((p) => {
          ;(p.proofImages || []).forEach((id) => {
            if (id && id.startsWith('cloud://')) allCloudIds.push(id)
          })
        })
        const urlMap = await this.resolveCloudImageUrls(allCloudIds)

        const list = punishments.map(item => {
          // 计算剩余时间
          let remainText = ''
          if (item.status === 'pending' || item.status === 'submitted') {
            const expireTime = new Date(item.expireTime).getTime()
            const now = Date.now()
            const diff = expireTime - now
            if (diff > 0) {
              const days = Math.floor(diff / (24 * 60 * 60 * 1000))
              const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
              remainText = days > 0 ? `剩余 ${days}天${hours}小时` : `剩余 ${hours}小时`
            } else {
              remainText = '已超时'
            }
          }

          // 状态映射
          let statusText = ''
          let statusClass = ''
          switch (item.status) {
            case 'pending':
              statusText = '待完成'
              statusClass = 'status-pending'
              break
            case 'submitted':
              statusText = '待审核'
              statusClass = 'status-submitted'
              break
            case 'approved':
              statusText = '已完成'
              statusClass = 'status-approved'
              break
            case 'rejected':
              statusText = '未通过'
              statusClass = 'status-rejected'
              break
            case 'expired':
              statusText = '已超时'
              statusClass = 'status-expired'
              break
            default:
              statusText = item.status
              statusClass = ''
          }

          // 转换图片URL：只保留有效http URL
          const proofImages = (item.proofImages || [])
            .map((id) => {
              const tempUrl = urlMap[id]
              return (tempUrl && tempUrl.startsWith('http')) ? tempUrl : ''
            })
            .filter((url) => url)

          return {
            id: item._id || item.id,
            content: item.dareContent || item.punishContent || '',
            status: item.status,
            statusText,
            statusClass,
            missDate: item.missDate || item.date || '',
            remainText,
            expireTime: item.expireTime || '',
            createdAt: item.createdAt || '',
            proofImages,
            proofText: item.proofText || '',
            rejectReason: item.rejectReason || ''
          }
        })

        this.setData({ punishmentList: list })
      } else {
        wx.showToast({ title: res.result?.message || '加载失败', icon: 'none' })
      }
    } catch (err) {
      console.error('加载惩罚列表失败:', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    this.setData({ loading: false })
  },

  /**
   * 切换 Tab
   */
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    this.setData({ activeTab: tab })
  },

  /**
   * 获取当前 Tab 的列表
   */
  getFilteredList() {
    const { punishmentList, activeTab } = this.data
    switch (activeTab) {
      case 'pending':
        return punishmentList.filter(p => p.status === 'pending' || p.status === 'rejected')
      case 'submitted':
        return punishmentList.filter(p => p.status === 'submitted')
      case 'completed':
        return punishmentList.filter(p => p.status === 'approved' || p.status === 'expired')
      default:
        return punishmentList
    }
  },

  /**
   * 点击惩罚项 - 查看详情
   */
  onPunishTap(e) {
    const id = e.currentTarget.dataset.id
    const punish = this.data.punishmentList.find(p => p.id === id)
    if (punish) {
      this.setData({
        showDetailModal: true,
        detailPunish: punish
      })
    }
  },

  /**
   * 关闭详情弹窗
   */
  closeDetail() {
    this.setData({ showDetailModal: false, detailPunish: null })
  },

  /**
   * 打开提交证明弹窗
   */
  openSubmitModal(e) {
    const id = e.currentTarget.dataset.id
    this.setData({
      showSubmitModal: true,
      currentPunishId: id,
      proofImages: [],
      proofText: ''
    })
  },

  /**
   * 关闭提交证明弹窗
   */
  closeSubmitModal() {
    this.setData({
      showSubmitModal: false,
      currentPunishId: '',
      proofImages: [],
      proofText: ''
    })
  },

  /**
   * 选择证明图片
   */
  chooseProofImage() {
    const maxCount = 3 - this.data.proofImages.length
    if (maxCount <= 0) {
      wx.showToast({ title: '最多上传3张图片', icon: 'none' })
      return
    }
    wx.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const newImages = this.data.proofImages.concat(res.tempFilePaths)
        this.setData({ proofImages: newImages })
      }
    })
  },

  /**
   * 删除已选图片
   */
  removeProofImage(e) {
    const index = e.currentTarget.dataset.index
    const images = this.data.proofImages
    images.splice(index, 1)
    this.setData({ proofImages: images })
  },

  /**
   * 预览证明图片
   */
  previewProofImage(e) {
    const url = e.currentTarget.dataset.url
    wx.previewImage({
      current: url,
      urls: this.data.proofImages
    })
  },

  /**
   * 输入证明文字
   */
  onProofTextInput(e) {
    this.setData({ proofText: e.detail.value })
  },

  /**
   * 提交证明
   */
  async submitProof() {
    const { currentPunishId, proofImages, proofText } = this.data

    if (proofImages.length === 0 && !proofText.trim()) {
      wx.showToast({ title: '请上传图片或填写说明', icon: 'none' })
      return
    }

    this.setData({ uploading: true })
    wx.showLoading({ title: '上传中...', mask: true })

    try {
      // 上传图片到云存储
      const cloudImages = []
      for (const filePath of proofImages) {
        const ext = (filePath.match(/\.(\w+)$/) || [, 'jpg'])[1]
        const cloudPath = `punishments/${currentPunishId}/${Date.now()}.${ext}`
        const uploadRes = await wx.cloud.uploadFile({ cloudPath, filePath })
        cloudImages.push(uploadRes.fileID)
      }

      // 调用云函数提交证明
      const res = await wx.cloud.callFunction({
        name: 'submitPunishmentProof',
        data: {
          punishmentId: currentPunishId,
          proofImages: cloudImages,
          proofText: proofText.trim()
        }
      })

      wx.hideLoading()

      if (res.result && res.result.success) {
        wx.showToast({ title: '提交成功，等待审核', icon: 'success' })
        this.closeSubmitModal()
        this.loadPunishments()
      } else {
        wx.showToast({ title: res.result?.message || '提交失败', icon: 'none' })
      }
    } catch (err) {
      wx.hideLoading()
      console.error('提交证明失败:', err)
      wx.showToast({ title: '提交失败，请重试', icon: 'none' })
    }

    this.setData({ uploading: false })
  },

  /**
   * 预览详情中的证明图片
   */
  previewDetailImage(e) {
    const url = e.currentTarget.dataset.url
    const images = (this.data.detailPunish && this.data.detailPunish.proofImages) || []
    wx.previewImage({
      current: url,
      urls: images
    })
  },

  /**
   * 返回
   */
  goBack() {
    wx.navigateBack()
  }
})
