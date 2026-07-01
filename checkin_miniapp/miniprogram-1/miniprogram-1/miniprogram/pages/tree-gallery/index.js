// pages/tree-gallery/tree-gallery.js
const treeHelper = require('../../utils/treeHelper.js')

// 静态声明图片路径，避免打包时被过滤
const TREE_IMAGE_ASSETS = treeHelper.getAllTreeImageAssets()

Page({
  data: {
    groupId: '',
    isLeader: false,

    // 当前树木展示
    currentSpecies: 'oak',
    currentSpeciesName: '橡树',
    currentStage: 'seed',
    currentStageName: '种子',
    treeImagePath: TREE_IMAGE_ASSETS[0],
    currentEnergy: 0,
    lifetimeEnergy: 0,
    consecutiveFullDays: 0,

    // 能量进度（顶部能量条）
    energyProgress: {
      percent: 0,
      displayText: '0/2400'
    },

    // 树种卡片列表
    speciesList: [],

    // 图片加载错误兜底
    imageLoadError: {},

    // 最大能量（用于进度条计算）
    MAX_ENERGY: 2400
  },

  onLoad(options) {
    const groupId = options.groupId || wx.getStorageSync('currentGroupId') || ''
    this.setData({ groupId })
    // 先从本地存储渲染，避免白屏
    this.syncFromStorage()
    // 拉取云端最新数据（写入 currentGroup 后再刷新 UI）
    this.loadData()
  },

  onShow() {
    // 关键：每次进入页面都从 wx.getStorageSync('currentGroup') 读取最新
    // 这样切换树种完成后，返回图鉴/首页/详情页都能读到最新
    this.syncFromStorage()
    this.loadData()
  },

  /**
   * 从 wx.getStorageSync('currentGroup') 读取最新小组数据
   * 所有显示字段都从这里推导：能量条、累计能量、形态、树种列表
   */
  syncFromStorage() {
    try {
      const app = getApp()
      let stored = null
      if (app && typeof app.readCurrentGroup === 'function') {
        stored = app.readCurrentGroup()
      }
      // 兜底：直接读本地
      if (!stored) {
        stored = wx.getStorageSync('currentGroup') || null
      }
      if (!stored) return

      const species = stored.currentSpecies || stored.currentTreeType || 'oak'
      const energy = Number(stored.currentEnergy || 0)
      const lifetimeEnergy = Number(stored.lifetimeEnergy || energy || 0)
      const consecutiveFullDays = Number(stored.consecutiveFullDays || 0)
      const unlockedSpecies = stored.unlockedSpecies || []
      const isLeader = stored.isLeader === true || stored.isLeader === 'leader' || this.data.isLeader

      const stage = treeHelper.getStageByEnergy(energy)
      const percent = Math.min(100, Math.floor((energy / 2400) * 100))

      // 生成树种列表（全部使用 treeHelper 统一计算）
      const allSpecies = treeHelper.getAllSpeciesConfig()
      const speciesList = allSpecies.map((config) => {
        const isUnlocked = treeHelper.isSpeciesUnlocked(
          config.code,
          lifetimeEnergy,        // 解锁判断必须用累计总能量
          consecutiveFullDays,
          unlockedSpecies
        )
        const finalStage = treeHelper.getStageByEnergy(2400)
        const imagePath = treeHelper.getTreeImagePath(config.code, finalStage.code)
        const isCurrent = species === config.code
        const progressText = treeHelper.getUnlockProgressText(
          config.code,
          lifetimeEnergy,
          consecutiveFullDays
        )
        return {
          code: config.code,
          name: config.name,
          unlockCondition: config.unlockCondition,
          imagePath,
          isUnlocked,
          isCurrent,
          progressText,
          hasImage: isUnlocked
        }
      })

      this.setData({
        groupId: stored.groupId || this.data.groupId,
        isLeader,
        currentSpecies: species,
        currentSpeciesName: treeHelper.getSpeciesName(species),
        currentStage: stage.code,
        currentStageName: stage.name,
        treeImagePath: treeHelper.getTreeImagePath(species, stage.code),
        currentEnergy: energy,
        lifetimeEnergy,
        consecutiveFullDays,
        energyProgress: {
          percent,
          displayText: `${energy}/2400`
        },
        speciesList
      })
    } catch (err) {
      console.error('[tree-gallery] syncFromStorage 失败', err)
    }
  },

  /**
   * 从云端拉取最新小组数据，写回 currentGroup 存储，再刷新 UI
   */
  async loadData() {
    try {
      const groupId = this.data.groupId || wx.getStorageSync('currentGroupId') || ''
      if (!groupId) return

      const res = await wx.cloud.callFunction({
        name: 'getGroupData',
        data: { groupId }
      })
      if (!res.result || !res.result.success) return

      const currentGroup = res.result
      const actualGroupId = groupId

      // 字段归一化（与共振树首页 getGroupData 读取逻辑一致）
      const species = currentGroup.currentSpecies || currentGroup.currentTreeType || 'oak'
      const energy = treeHelper.getGroupCurrentEnergy(currentGroup)
      const lifetimeEnergy =
        Number(currentGroup.lifetimeEnergy || currentGroup.totalEnergy || energy || 0)
      const consecutiveFullDays =
        Number(currentGroup.consecutiveFullDays || currentGroup.userContinuousDays || 0)
      const checkedCount = Number(currentGroup.todayCheckedInCount || 0)
      const memberCount = Number(currentGroup.memberCount || 0)
      const unlockedSpecies = currentGroup.unlockedSpecies || [
        {
          species: 'oak',
          name: '橡树',
          finalStage: 'mature',
          finalEnergy: 0,
          unlockDate: new Date().toISOString()
        }
      ]
      const isLeader = currentGroup.isLeader === true

      const unified = {
        groupId: actualGroupId,
        name: currentGroup.groupName || currentGroup.name,
        currentEnergy: energy,
        lifetimeEnergy,
        currentSpecies: species,
        memberCount,
        totalMembers: currentGroup.maxMembers || memberCount || 8,
        checkedCount,
        consecutiveFullDays,
        unlockedSpecies,
        treeLevel: currentGroup.treeLevel,
        isPublic: currentGroup.isPublic,
        isLeader,
        punishMode: currentGroup.punishMode
      }

      // 写回统一存储（首页、小组详情 onShow 时会自动读到）
      const app = getApp()
      if (app && typeof app.saveCurrentGroup === 'function') {
        app.saveCurrentGroup(unified)
      } else {
        wx.setStorageSync('currentGroup', unified)
      }
      if (app && typeof app.setGroupCache === 'function') {
        app.setGroupCache(actualGroupId, currentGroup)
      }

      // 用同一份数据刷新 UI
      this.syncFromStorage()
    } catch (err) {
      console.error('[tree-gallery] loadData 失败', err)
    }
  },

  /**
   * 顶部刷新按钮
   */
  onRefresh() {
    this.loadData()
    wx.showToast({ title: '已刷新', icon: 'success' })
  },

  /**
   * 图片加载失败，用 emoji 兜底
   */
  onImageError(e) {
    const code = e.currentTarget.dataset.code
    if (!code) return
    const errors = Object.assign({}, this.data.imageLoadError, { [code]: true })
    this.setData({ imageLoadError: errors })
  },

  /**
   * 点击树种卡片底部的「切换到此树种」按钮（仅组长可见）
   */
  async onSwitchSpecies(e) {
    const targetSpecies = e.currentTarget.dataset.species
    if (!targetSpecies) return

    // 1. 仅组长可切换
    if (!this.data.isLeader) {
      wx.showToast({ title: '只有组长可以切换树种', icon: 'none' })
      return
    }

    // 2. 已是当前树种
    if (targetSpecies === this.data.currentSpecies) {
      wx.showToast({ title: '当前已是该树种', icon: 'none' })
      return
    }

    // 3. 能量检查：currentEnergy >= 2400
    const currentEnergy = Number(this.data.currentEnergy || 0)
    if (currentEnergy < 2400) {
      wx.showModal({
        title: '无法切换',
        content: `切换树种需要 2400 能量，当前仅有 ${currentEnergy} 能量，继续打卡积攒能量吧~`,
        showCancel: false,
        confirmColor: '#2d5a3f'
      })
      return
    }

    // 4. 二次确认
    const targetName = treeHelper.getSpeciesName(targetSpecies)
    const currentName = this.data.currentSpeciesName
    const confirmRes = await new Promise((resolve) => {
      wx.showModal({
        title: '切换树种',
        content: `将消耗 2400 能量，把「${currentName}」记录进图鉴，并切换为「${targetName}」继续成长。确定切换？`,
        confirmText: '确定切换',
        cancelText: '取消',
        confirmColor: '#2d5a3f',
        success: (res) => resolve(res.confirm === true)
      })
    })
    if (!confirmRes) return

    // 5. 执行切换（先写本地存储，再尝试调用云函数）
    wx.showLoading({ title: '切换中...', mask: true })
    try {
      // 5.1 读取最新 currentGroup
      const app = getApp()
      let stored = null
      if (app && typeof app.readCurrentGroup === 'function') {
        stored = app.readCurrentGroup()
      }
      if (!stored) {
        stored = wx.getStorageSync('currentGroup') || {}
      }

      const originSpecies = stored.currentSpecies || this.data.currentSpecies
      const originEnergy = Number(stored.currentEnergy || this.data.currentEnergy || 0)
      const originStage = treeHelper.getStageByEnergy(originEnergy)
      const lifetimeEnergy =
        Number(stored.lifetimeEnergy || this.data.lifetimeEnergy || originEnergy)

      // 5.2 把旧树种 + 当前形态/能量 追加到 unlockedSpecies（去重）
      const unlockedSpecies = Array.isArray(stored.unlockedSpecies)
        ? stored.unlockedSpecies.slice()
        : []
      const existIndex = unlockedSpecies.findIndex(
        (it) => it && it.species === originSpecies
      )
      const newRecord = {
        species: originSpecies,
        name: treeHelper.getSpeciesName(originSpecies),
        finalStage: originStage.code,
        finalStageName: originStage.name,
        finalEnergy: originEnergy,
        unlockDate: new Date().toISOString()
      }
      if (existIndex >= 0) {
        unlockedSpecies[existIndex] = Object.assign({}, unlockedSpecies[existIndex], newRecord)
      } else {
        unlockedSpecies.push(newRecord)
      }

      // 5.3 计算新能量（- 2400），累计总能量保持不回退
      const newEnergy = Math.max(0, originEnergy - 2400)
      const newLifetime = Math.max(lifetimeEnergy, newEnergy)

      const nextGroup = Object.assign({}, stored, {
        currentSpecies: targetSpecies,
        currentEnergy: newEnergy,
        lifetimeEnergy: newLifetime,
        unlockedSpecies,
        updatedAt: Date.now()
      })

      // 5.4 写回 wx.getStorageSync('currentGroup')
      if (app && typeof app.saveCurrentGroup === 'function') {
        app.saveCurrentGroup(nextGroup)
      } else {
        wx.setStorageSync('currentGroup', nextGroup)
      }

      // 5.5 尝试调用云函数同步到云端（失败不阻断本地 UI 刷新）
      try {
        await wx.cloud.callFunction({
          name: 'switchTreeSpecies',
          data: {
            groupId: this.data.groupId,
            newSpecies: targetSpecies
          }
        })
      } catch (cloudErr) {
        console.warn('[tree-gallery] 云端切换失败，本地已更新', cloudErr)
      }

      // 5.6 触发事件，让首页等其他页面可通过 groupDataChanged 刷新
      if (app && typeof app.emit === 'function') {
        app.emit('groupDataChanged', {
          groupId: this.data.groupId,
          source: 'switchTreeSpecies'
        })
      }

      wx.hideLoading()
      wx.showToast({ title: `已切换为${targetName}`, icon: 'success' })

      // 5.7 刷新本页数据
      this.syncFromStorage()
      // 延迟一小段时间再拉云端，避免竞态
      setTimeout(() => this.loadData(), 600)
    } catch (err) {
      wx.hideLoading()
      console.error('[tree-gallery] 切换树种失败', err)
      wx.showToast({ title: '切换失败，请重试', icon: 'none' })
    }
  },

  onBackHome() {
    wx.switchTab({ url: '/pages/index/index' })
  }
})