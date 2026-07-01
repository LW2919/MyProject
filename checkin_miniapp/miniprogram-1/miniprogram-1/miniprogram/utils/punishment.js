// utils/punishment.js
// 惩罚相关工具函数

/**
 * 检查用户是否可以打卡
 * 如果有 pending 或 rejected 状态的惩罚，则不能打卡
 * @param {string} openid - 用户openid
 * @returns {Promise<{canCheckin: boolean, punishContent?: string, remainTime?: string}>}
 */
async function checkCanCheckin(openid) {
  if (!openid) {
    return { canCheckin: true }
  }

  try {
    const res = await wx.cloud.callFunction({
      name: 'getMyPunishments',
      data: {}
    })

    if (res.result?.success) {
      const punishments = res.result.punishments || []
      // 查找 pending 或 rejected 状态的惩罚
      const blocking = punishments.find(p =>
        p.status === 'pending' || p.status === 'rejected'
      )

      if (blocking) {
        // 计算剩余时间
        let remainTime = ''
        if (blocking.expireTime) {
          const diff = new Date(blocking.expireTime).getTime() - Date.now()
          if (diff > 0) {
            const days = Math.floor(diff / (24 * 60 * 60 * 1000))
            const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
            remainTime = days > 0 ? `${days}天${hours}小时` : `${hours}小时`
          } else {
            remainTime = '已超时'
          }
        }

        return {
          canCheckin: false,
          punishContent: blocking.dareContent || '未知惩罚',
          remainTime,
          punishmentId: blocking._id
        }
      }
    }

    return { canCheckin: true }
  } catch (err) {
    console.error('检查打卡权限失败:', err)
    // 检查失败时允许打卡，避免阻塞正常流程
    return { canCheckin: true }
  }
}

/**
 * 获取小组信息（包含 punishMode 和 adventureList）
 * @param {string} groupId - 小组ID
 * @returns {Promise<{punishMode: string, adventureList: Array, groupName: string, memberCount: number}>}
 */
async function getGroupInfo(groupId) {
  if (!groupId) {
    return { punishMode: 'mild', adventureList: [], groupName: '', memberCount: 0 }
  }

  try {
    const res = await wx.cloud.callFunction({
      name: 'getGroupData',
      data: { groupId }
    })

    if (res.result?.success) {
      return {
        punishMode: res.result.punishMode || 'mild',  // mild / dare / charity
        adventureList: res.result.adventureList || [],
        groupName: res.result.groupName || '',
        memberCount: res.result.memberCount || 0
      }
    }

    return { punishMode: 'mild', adventureList: [], groupName: '', memberCount: 0 }
  } catch (err) {
    console.error('获取小组信息失败:', err)
    return { punishMode: 'mild', adventureList: [], groupName: '', memberCount: 0 }
  }
}

/**
 * 执行轮盘流程（封装完整的轮盘触发逻辑）
 * 只有大冒险模式（dare）才会触发轮盘
 * @param {Object} options
 * @param {string} options.groupId - 小组ID
 * @param {string} options.userId - 用户openid
 * @param {string} options.missDate - 缺卡日期
 * @returns {Promise<{shouldShow: boolean, reason?: string, adventureList?: Array}>}
 */
async function executeWheelFlow({ groupId, userId, missDate }) {
  if (!groupId || !userId || !missDate) {
    return { shouldShow: false, reason: '缺少必要参数' }
  }

  // 1. 检查小组类型（只有大冒险模式才触发轮盘）
  const groupData = await getGroupInfo(groupId)
  if (groupData.punishMode !== 'dare') {
    return { shouldShow: false, reason: '当前小组不是大冒险类型' }
  }

  if (!groupData.adventureList || groupData.adventureList.length === 0) {
    return { shouldShow: false, reason: '小组没有设置冒险内容' }
  }

  // 2. 检查是否已有该日期的惩罚
  try {
    const res = await wx.cloud.callFunction({
      name: 'getMyPunishments',
      data: {}
    })

    if (res.result?.success) {
      const existing = (res.result.punishments || []).find(p =>
        p.missDate === missDate && p.groupId === groupId
      )
      if (existing) {
        return { shouldShow: false, reason: '该日期已有惩罚记录' }
      }
    }
  } catch (err) {
    console.error('查重失败:', err)
  }

  return {
    shouldShow: true,
    adventureList: groupData.adventureList
  }
}

module.exports = {
  checkCanCheckin,
  getGroupInfo,
  executeWheelFlow
}