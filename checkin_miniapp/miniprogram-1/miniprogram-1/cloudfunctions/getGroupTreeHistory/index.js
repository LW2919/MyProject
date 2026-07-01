const {
  cloud, initCloud, getDb, findGroup, findGroupMember
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { groupId } = event

  if (!groupId) return { success: false, message: '缺少 groupId' }

  try {
    const group = await findGroup(db, groupId)
    if (!group) return { success: false, message: '小组不存在' }

    const member = await findGroupMember(db, groupId, OPENID)
    if (!member) return { success: false, message: '你不是该小组成员' }

    const res = await db.collection('group_tree_history')
      .where({ groupId })
      .limit(50)
      .get()

    const history = res.data
      .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
      .map((item) => ({
        treeType: item.treeType,
        treeName: item.treeName,
        totalEnergy: item.totalEnergy,
        daysTaken: item.daysTaken,
        withered: !!item.withered,
        completedAt: item.completedAt
      }))

    return { success: true, history, count: history.length }
  } catch (err) {
    console.error('getGroupTreeHistory error:', err)
    return { success: false, message: err.message || '获取种树历史失败', history: [] }
  }
}
