// cloudfunctions/switchTreeSpecies/index.js
// 切换小组树种的云函数
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const { OPENID } = wxContext
  const { groupId, newSpecies } = event || {}

  // 参数校验
  if (!groupId || !newSpecies) {
    return { success: false, message: '缺少必要参数' }
  }

  // 校验树种
  const validSpecies = ['oak', 'maple', 'cherry', 'pine']
  if (!validSpecies.includes(newSpecies)) {
    return { success: false, message: '未知树种' }
  }

  try {
    // 查找小组并验证组长身份
    const groupRes = await db.collection('groups').where({ groupId }).limit(1).get()
    if (!groupRes.data || groupRes.data.length === 0) {
      return { success: false, message: '小组不存在' }
    }
    const group = groupRes.data[0]
    if (group.leaderOpenid !== OPENID) {
      return { success: false, message: '只有组长可以切换树种' }
    }

    // 不能切换为当前树种
    const currentSpecies = group.currentSpecies || 'oak'
    if (currentSpecies === newSpecies) {
      return { success: false, message: '当前已是该树种' }
    }

    // 校验能量是否满足（>= 2400）
    const currentEnergy = Number(group.currentEnergy || 0)
    if (currentEnergy < 2400) {
      return { success: false, message: '能量不足2400，无法切换树种' }
    }

    // 计算新能量（扣除 2400）
    const newEnergy = currentEnergy - 2400

    // 保存旧树种到图鉴
    const unlockedSpecies = group.unlockedSpecies || []
    const oldTreeRecord = {
      species: currentSpecies,
      name: getSpeciesName(currentSpecies),
      finalStage: getStageByEnergy(currentEnergy).code,
      finalStageName: getStageByEnergy(currentEnergy).name,
      finalEnergy: currentEnergy,
      unlockDate: new Date().toISOString()
    }
    // 避免重复添加同一树种
    const alreadyInList = unlockedSpecies.some(item => item.species === currentSpecies)
    let updatedUnlockedSpecies = unlockedSpecies
    if (!alreadyInList) {
      updatedUnlockedSpecies = [...unlockedSpecies, oldTreeRecord]
    }
    // 确保新树种也在解锁列表中
    const newSpeciesInList = updatedUnlockedSpecies.some(item => item.species === newSpecies)
    if (!newSpeciesInList) {
      const newTreeRecord = {
        species: newSpecies,
        name: getSpeciesName(newSpecies),
        finalStage: 'seed',
        finalStageName: '种子',
        finalEnergy: newEnergy,
        unlockDate: new Date().toISOString()
      }
      updatedUnlockedSpecies = [...updatedUnlockedSpecies, newTreeRecord]
    }

    // 更新小组数据
    await db.collection('groups').doc(group._id).update({
      data: {
        currentSpecies: newSpecies,
        currentEnergy: newEnergy,
        currentStage: getStageByEnergy(newEnergy).code,
        unlockedSpecies: updatedUnlockedSpecies,
        lastUpdateTime: new Date()
      }
    })

    // 发送通知（存入 messages 集合）
    try {
      const membersRes = await db.collection('group_members').where({ groupId }).get()
      const memberList = membersRes.data || []
      for (const member of memberList) {
        await db.collection('messages').add({
          data: {
            userId: member.openid,
            type: 'tree_switch',
            title: '小组树种变更',
            content: `组长将小组树木切换为「${getSpeciesName(newSpecies)}」，初始能量为 ${newEnergy}`,
            relatedId: groupId,
            read: false,
            createTime: new Date()
          }
        })
      }
    } catch (msgErr) {
      console.error('发送通知失败', msgErr)
    }

    return {
      success: true,
      message: '切换成功',
      newSpecies,
      newEnergy
    }
  } catch (err) {
    console.error('切换树种失败', err)
    return {
      success: false,
      message: '操作失败：' + (err.errMsg || err.message || '未知错误')
    }
  }
}

// 辅助函数：树种名称映射
function getSpeciesName(species) {
  const names = {
    oak: '橡树',
    maple: '枫树',
    cherry: '樱花树',
    pine: '松树'
  }
  return names[species] || '橡树'
}

// 辅助函数：根据能量获取阶段
function getStageByEnergy(energy) {
  const e = Number(energy) || 0
  if (e < 150) return { code: 'seed', name: '种子' }
  if (e < 450) return { code: 'sprout', name: '嫩芽' }
  if (e < 900) return { code: 'seedling', name: '小树苗' }
  if (e < 1500) return { code: 'growing', name: '成长树' }
  if (e < 2400) return { code: 'flowering', name: '开花树' }
  return { code: 'mature', name: '共振大树' }
}
