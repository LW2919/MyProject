const {
  cloud, initCloud, getDb, findGroup, recordTreeHistory, TREE_STATUS
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { groupId, treeType } = event

  if (!groupId) return { success: false, message: '缺少 groupId' }
  if (!treeType) return { success: false, message: '缺少 treeType' }

  try {
    const group = await findGroup(db, groupId)
    if (!group) return { success: false, message: '小组不存在' }
    if (group.leaderOpenid !== OPENID) {
      return { success: false, message: '仅组长可切换树种' }
    }
    if (group.treeStatus !== TREE_STATUS.MATURE) {
      return { success: false, message: '当前树木尚未成熟，无法切换' }
    }
    if (treeType === group.currentTreeType) {
      return { success: false, message: '请选择不同的树种' }
    }

    const catalogRes = await db.collection('tree_catalog')
      .where({ treeType }).limit(1).get()
    if (catalogRes.data.length === 0) {
      return { success: false, message: '无效的树种' }
    }
    const newTree = catalogRes.data[0]
    const now = new Date().toISOString()

    await recordTreeHistory(db, group, { withered: false, completedAt: now })

    await db.collection('groups').doc(group._id).update({
      data: {
        currentTreeType: treeType,
        treeEnergy: 0,
        treeLevel: 0,
        treeStatus: TREE_STATUS.GROWING,
        updatedAt: now
      }
    })

    const membersRes = await db.collection('group_members')
      .where({ groupId, status: 'active' }).get()
    for (const m of membersRes.data) {
      await db.collection('messages').add({
        data: {
          toOpenid: m.openid, fromOpenid: OPENID, groupId,
          type: 'tree_mature',
          title: '小组开始种植新树',
          content: `「${group.name}」已切换为${newTree.icon}${newTree.name}，一起继续共振吧！`,
          relatedId: groupId, read: false, createdAt: now
        }
      })
    }

    return {
      success: true,
      message: `已切换为${newTree.name}`,
      currentTreeType: treeType,
      treeName: newTree.name,
      treeIcon: newTree.icon,
      treeStatus: TREE_STATUS.GROWING
    }
  } catch (err) {
    console.error('switchTree error:', err)
    return { success: false, message: err.message || '切换树种失败' }
  }
}
