Page({
  data: {
    userProfile: {
      avatarUrl: '',
      nickname: '',
      bio: '',
      gender: '不展示',
      birthday: ''
    },
    originalProfile: null,
    hasChanged: false,
    nicknameMax: 20,
    bioMax: 100,
    nicknameLength: 0,
    bioLength: 0,
    genderOptions: ['男', '女', '不展示'],
    genderIndex: 2,
    loading: true
  },

  onLoad() {
    this.loadProfile()
  },

  async loadProfile() {
    wx.showLoading({ title: '加载中...' })
    try {
      const res = await wx.cloud.callFunction({ name: 'getUserStats', data: {} })
      if (res.result?.success) {
        const stats = res.result
        const profile = {
          avatarUrl: stats.avatarUrl || '',
          nickname: stats.userName || '',
          bio: stats.userSlogan || '',
          gender: stats.gender || '不展示',
          birthday: stats.birthday || ''
        }
        const genderIndex = this.data.genderOptions.indexOf(profile.gender)
        this.setData({
          userProfile: profile,
          nicknameLength: profile.nickname.length,
          bioLength: profile.bio.length,
          genderIndex: genderIndex >= 0 ? genderIndex : 2,
          originalProfile: JSON.parse(JSON.stringify(profile)),
          loading: false
        })
      }
    } catch (err) {
      console.error('加载资料失败', err)
    }
    wx.hideLoading()
  },

  checkChanges() {
    const current = JSON.stringify(this.data.userProfile)
    const original = JSON.stringify(this.data.originalProfile)
    this.setData({ hasChanged: current !== original })
  },

  onBack() {
    if (this.data.hasChanged) {
      wx.showModal({
        title: '提示',
        content: '资料已修改，是否保存？',
        confirmText: '保存',
        cancelText: '不保存',
        success: (res) => {
          if (res.confirm) this.doSave()
          else wx.navigateBack({ delta: 1 })
        }
      })
    } else {
      wx.navigateBack({ delta: 1 })
    }
  },

  onSave() {
    if (!this.data.hasChanged) {
      wx.showToast({ title: '没有修改', icon: 'none' })
      return
    }
    this.doSave()
  },

  async uploadAvatar(filePath) {
    const ext = (filePath.match(/\.(\w+)$/) || [, 'jpg'])[1]
    const cloudPath = `avatars/${Date.now()}.${ext}`
    const uploadRes = await wx.cloud.uploadFile({ cloudPath, filePath })
    return uploadRes.fileID
  },

  async doSave() {
    const { userProfile, originalProfile } = this.data
    const nickname = (userProfile.nickname || '').trim()
    const bio = (userProfile.bio || '').trim()

    if (!nickname) {
      wx.showToast({ title: '昵称不能为空', icon: 'none' })
      return
    }

    const avatarChanged = userProfile.avatarUrl !== originalProfile.avatarUrl
    const profileChanged = nickname !== (originalProfile.nickname || '').trim()
      || bio !== (originalProfile.bio || '').trim()
      || avatarChanged
      || userProfile.gender !== originalProfile.gender
      || userProfile.birthday !== originalProfile.birthday

    if (!profileChanged) {
      wx.showToast({ title: '没有修改', icon: 'none' })
      return
    }

    wx.showLoading({ title: '保存中...' })

    try {
      const payload = {
        nickName: nickname,
        slogan: bio,
        gender: userProfile.gender,
        birthday: userProfile.birthday || ''
      }
      let avatarUrl = userProfile.avatarUrl

      if (avatarChanged && avatarUrl) {
        if (!avatarUrl.startsWith('cloud://') && !avatarUrl.startsWith('http')) {
          try {
            avatarUrl = await this.uploadAvatar(avatarUrl)
          } catch (uploadErr) {
            wx.hideLoading()
            console.error('头像上传失败', uploadErr)
            wx.showToast({ title: '头像上传失败，请重试', icon: 'none' })
            return
          }
        }
        payload.avatarUrl = avatarUrl
      }

      const res = await wx.cloud.callFunction({
        name: 'updateUserProfile',
        data: payload
      })

      wx.hideLoading()
      if (res.result?.success) {
        // ✅ 关键：保存成功后同步更新全局缓存 + 本地存储，并广播事件
        // 1. 更新全局缓存（getApp().userCache）
        getApp().setUserCache({
          nickName: nickname,
          avatarUrl: avatarUrl || userProfile.avatarUrl || '',
          slogan: bio,
          gender: userProfile.gender,
          birthday: userProfile.birthday || ''
        })
        // 2. 清理小组缓存（成员列表中当前用户的昵称已变更）
        getApp().clearGroupCache()
        // 3. 广播事件：通知所有展示昵称/成员列表的页面重新拉取数据
        getApp().emit('userDataChanged', {
          nickName: nickname,
          source: 'editProfile'
        })
        wx.showToast({ title: '保存成功', icon: 'success' })
        setTimeout(() => wx.navigateBack(), 1500)
      } else {
        const msg = res.result?.message || '保存失败'
        const hint = msg.includes('FUNCTION_NOT_FOUND') || msg.includes('找不到')
          ? '请先部署 updateUserProfile 云函数'
          : msg
        wx.showToast({ title: hint, icon: 'none', duration: 2500 })
      }
    } catch (err) {
      wx.hideLoading()
      console.error('保存资料失败', err)
      const errMsg = err.errMsg || err.message || ''
      const hint = errMsg.includes('FUNCTION_NOT_FOUND') || errMsg.includes('-501000')
        ? '请先部署 updateUserProfile 云函数'
        : (errMsg || '保存失败')
      wx.showToast({ title: hint, icon: 'none', duration: 2500 })
    }
  },

  onChangeAvatar() {
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success: (res) => {
        const sourceType = res.tapIndex === 0 ? ['camera'] : ['album']
        wx.chooseImage({
          count: 1,
          sourceType,
          sizeType: ['compressed'],
          success: (chooseRes) => {
            this.setData({ 'userProfile.avatarUrl': chooseRes.tempFilePaths[0] })
            this.checkChanges()
          }
        })
      }
    })
  },

  onNicknameInput(e) {
    const value = e.detail.value.slice(0, this.data.nicknameMax)
    this.setData({
      'userProfile.nickname': value,
      nicknameLength: value.length
    })
    this.checkChanges()
  },

  onBioInput(e) {
    const value = e.detail.value.slice(0, this.data.bioMax)
    this.setData({
      'userProfile.bio': value,
      bioLength: value.length
    })
    this.checkChanges()
  },

  onGenderChange(e) {
    const index = Number(e.detail.value)
    this.setData({
      'userProfile.gender': this.data.genderOptions[index],
      genderIndex: index
    })
    this.checkChanges()
  },

  onBirthdayChange(e) {
    this.setData({ 'userProfile.birthday': e.detail.value })
    this.checkChanges()
  }
})
