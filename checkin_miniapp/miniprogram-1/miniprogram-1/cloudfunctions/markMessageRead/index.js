const { cloud, initCloud, getDb } = require('./utils')

exports.main = async (event) => {
  initCloud()
  const db = getDb()
  const { OPENID } = cloud.getWXContext()
  const { messageId, markAll = false } = event

  try {
    if (markAll) {
      const res = await db.collection('messages')
        .where({ toOpenid: OPENID, read: false })
        .get()
      for (const msg of res.data) {
        await db.collection('messages').doc(msg._id).update({ data: { read: true } })
      }
      return { success: true, message: '已全部标记已读', updated: res.data.length }
    }

    if (!messageId) return { success: false, message: '缺少 messageId' }

    const msgRes = await db.collection('messages').doc(messageId).get()
    const msg = msgRes.data
    if (!msg) return { success: false, message: '消息不存在' }
    if (msg.toOpenid !== OPENID) return { success: false, message: '无权操作该消息' }

    await db.collection('messages').doc(messageId).update({ data: { read: true } })
    return { success: true, message: '已标记已读' }
  } catch (err) {
    console.error('markMessageRead error:', err)
    return { success: false, message: err.message || '标记已读失败' }
  }
}
