// cloudfunctions/updateUserProfile/index.js
// 完全自包含，不依赖 common 模块，直接使用 wx-server-sdk
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 更新用户资料（昵称、头像、签名、性别、生日）
 * 同时更新 users 和 group_members 表中的昵称，保证各页面展示一致
 *
 * 入参：
 *   nickName  {string}   昵称
 *   slogan    {string}   签名/个性签名
 *   avatarUrl {string}   头像 URL（可选）
 *   gender    {string}   性别（可选）
 *   birthday  {string}   生日（可选）
 */
exports.main = async (event) => {
  const db = cloud.database()
  const { OPENID } = cloud.getWXContext()

  const { nickName, slogan, avatarUrl, gender, birthday } = event || {}

  try {
    // 1. 查找用户记录
    const userRes = await db.collection('users').where({ openid: OPENID }).limit(1).get()
    if (userRes.data.length === 0) {
      return { success: false, message: '用户不存在' }
    }
    const userDocId = userRes.data[0]._id

    // 2. 构造 users 表更新字段
    const userUpdates = {}
    if (nickName !== undefined) userUpdates.nickName = nickName.trim()
    if (slogan !== undefined) userUpdates.slogan = slogan.trim()
    if (avatarUrl !== undefined) userUpdates.avatarUrl = avatarUrl
    if (gender !== undefined) userUpdates.gender = gender
    if (birthday !== undefined) userUpdates.birthday = birthday
    userUpdates.updatedAt = new Date().toISOString()

    // 3. 更新 users 表
    await db.collection('users').doc(userDocId).update({ data: userUpdates })

    // 4. 同步更新 group_members 表中该用户的 nickName（保证先锋榜/成员列表显示最新昵称）
    if (nickName !== undefined) {
      await db.collection('group_members')
        .where({ openid: OPENID, status: 'active' })
        .update({ data: { nickName: nickName.trim() } })
    }

    return {
      success: true,
      message: '资料更新成功',
      updatedFields: Object.keys(userUpdates)
    }
  } catch (err) {
    console.error('[updateUserProfile] 错误:', err)
    return { success: false, message: err.message || '更新失败' }
  }
}
