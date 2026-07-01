const {
  cloud,
  initCloud,
  getDb,
  ensureUser,
  findGroup,
  isGroupLeader,
  normalizePunishModeInput,
  witherThresholdToRate
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()

  const { groupId, name, punishMode, witherThreshold, isPublic, maxMembers, description, adventureList } = event

  if (!groupId) {
    return { success: false, message: '缺少 groupId' }
  }

  try {
    await ensureUser(db, OPENID)
    const group = await findGroup(db, groupId)
    if (!group) {
      return { success: false, message: '小组不存在' }
    }

    if (!isGroupLeader(group, OPENID)) {
      return { success: false, message: '只有组长可以修改小组信息' }
    }

    const updates = { updatedAt: new Date().toISOString() }

    if (name !== undefined) {
      const trimmed = String(name).trim()
      if (trimmed.length < 2) {
        return { success: false, message: '小组名称至少 2 个字' }
      }
      updates.name = trimmed
    }

    if (description !== undefined) {
      updates.description = String(description).trim()
    }

    if (punishMode !== undefined) {
      const normalized = normalizePunishModeInput(punishMode)
      if (!normalized) {
        return { success: false, message: '无效的惩罚模式，可选 mild/donate/fun' }
      }
      updates.punishMode = normalized
    }

    if (witherThreshold !== undefined) {
      const rate = witherThresholdToRate(witherThreshold)
      if (rate === null) {
        return { success: false, message: '无效的枯萎阈值' }
      }
      updates.checkinRateThreshold = rate
    }

    if (isPublic !== undefined) {
      updates.isPublic = Boolean(isPublic)
    }

    if (Array.isArray(adventureList)) {
      // 规范化：只保留字符串类型条目，去空白，去重
      const normalized = adventureList
        .map((it) => (typeof it === 'string' ? it : it?.name || it?.content || ''))
        .map((it) => String(it).trim())
        .filter((it) => it.length > 0)
        .filter((it, idx, arr) => arr.indexOf(it) === idx)
      updates.adventureList = normalized
    }

    if (maxMembers !== undefined) {
      const max = parseInt(maxMembers, 10)
      if (Number.isNaN(max) || max < 2 || max > 50) {
        return { success: false, message: '最大成员数需在 2～50 之间' }
      }
      if (max < (group.memberCount || 1)) {
        return { success: false, message: '最大成员数不能小于当前成员数' }
      }
      updates.maxMembers = max
    }

    if (Object.keys(updates).length <= 1) {
      return { success: false, message: '没有可更新的字段' }
    }

    await db.collection('groups').doc(group._id).update({ data: updates })

    return { success: true, message: '更新成功' }
  } catch (err) {
    console.error('updateGroupInfo error:', err)
    return { success: false, message: err.message || '更新小组信息失败' }
  }
}
