const {
  cloud, initCloud, getDb, getPunishmentById, shuffleArray
} = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { punishmentId } = event

  if (!punishmentId) return { success: false, message: '缺少 punishmentId' }

  try {
    const punishment = await getPunishmentById(db, punishmentId)
    if (!punishment) return { success: false, message: '惩罚记录不存在' }
    if (punishment.openid !== OPENID) return { success: false, message: '只能抽取自己的惩罚' }
    if (punishment.type !== 'dare') return { success: false, message: '该惩罚不是大冒险类型' }
    if (punishment.status === 'confirmed') {
      return { success: false, message: '惩罚已确认完成' }
    }

    if (punishment.dareContent) {
      return {
        success: true,
        message: '已抽取大冒险',
        dareContent: punishment.dareContent,
        dareTemplateId: punishment.dareTemplateId
      }
    }

    // 从所属小组的 adventureList 抽取，而非全局 dare_templates
    let list = []
    const groupId = punishment.groupId
    if (groupId) {
      const groupRes = await db.collection('groups')
        .where({ groupId })
        .limit(1)
        .get()
      if (groupRes.data.length > 0 && groupRes.data[0].adventureList && groupRes.data[0].adventureList.length > 0) {
        list = groupRes.data[0].adventureList
      }
    }

    // 兜底：如果小组没有设置 adventureList，再从全局 dare_templates 取
    if (list.length === 0) {
      const daresRes = await db.collection('dare_templates').where({ isActive: true }).get()
      list = daresRes.data
    }

    if (list.length === 0) {
      return { success: false, message: '大冒险题库为空' }
    }

    const picked = shuffleArray(list)[0]
    const now = new Date().toISOString()

    await db.collection('punishments').doc(punishmentId).update({
      data: {
        dareContent: picked.name || picked.content,
        dareTemplateId: picked.dareId || picked.name || '',
        status: 'in_progress',
        updatedAt: now
      }
    })

    return {
      success: true,
      message: '抽取成功',
      dareContent: picked.content,
      dareTemplateId: picked.dareId
    }
  } catch (err) {
    console.error('spinDare error:', err)
    return { success: false, message: err.message || '抽取大冒险失败' }
  }
}
