// cloudfunctions/getProcessedReviews/index.js
// 完全自包含，不依赖 common 模块
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 获取已处理的加入申请（approved / rejected）
 * 入参：{ groupId }（可选，不传则查所有组长小组）
 */
exports.main = async (event) => {
  const db = cloud.database()
  const { OPENID } = cloud.getWXContext()
  const { groupId } = event || {}

  try {
    // 查所有组长小组
    const groupsRes = await db.collection('groups')
      .where({ leaderOpenid: OPENID })
      .field({ groupId: true, name: true })
      .get()
    const leaderGroupIds = groupsRes.data.map((g) => g.groupId)
    const groupNameMap = {}
    groupsRes.data.forEach((g) => { groupNameMap[g.groupId] = g.name })

    if (leaderGroupIds.length === 0) {
      return { success: true, data: { applications: [] } }
    }

    const targetGroupIds = groupId
      ? (leaderGroupIds.includes(groupId) ? [groupId] : [])
      : leaderGroupIds

    if (targetGroupIds.length === 0) {
      return { success: true, data: { applications: [] } }
    }

    // 只查 approved 和 rejected
    const _ = db.command
    const res = await db.collection('group_join_requests')
      .where({
        groupId: _.in(targetGroupIds),
        status: _.in(['approved', 'rejected'])
      })
      .orderBy('reviewedAt', 'desc')
      .limit(50)
      .get()

    const applications = res.data.map((item) => ({
      applicantOpenid: item.applicantOpenid,
      applicantName: item.applicantName || '新用户',
      applicantAvatar: item.applicantAvatar || '👤',
      applyTime: item.applyTime,
      groupId: item.groupId,
      groupName: groupNameMap[item.groupId] || '未知小组',
      status: item.status,
      result: item.status === 'approved' ? '通过' : '拒绝',
      reviewTime: item.reviewedAt
        ? new Date(item.reviewedAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' })
        : ''
    }))

    return { success: true, data: { applications } }
  } catch (err) {
    console.error('[getProcessedReviews] 错误:', err)
    return { success: false, message: err.message || '获取已处理申请失败' }
  }
}
