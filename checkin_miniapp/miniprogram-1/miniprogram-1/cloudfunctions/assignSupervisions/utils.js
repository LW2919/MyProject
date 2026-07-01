const cloud = require('wx-server-sdk')

const CHECKIN_TYPE = { PHOTO: 'photo', TEXT: 'text', BUTTON: 'button' }
const CHECKIN_STATUS = { PENDING: 'pending', VALID: 'valid', INVALID: 'invalid', VETOED: 'vetoed' }
const PUNISH_MODE = { MILD: 'mild', FUN: 'fun', HARD: 'hard' }
const TREE_STATUS = { GROWING: 'growing', MATURE: 'mature', WITHERED: 'withered' }
const ENERGY_PERFECT_RATE = 10
const SUPERVISION_FAIL_THRESHOLD = 2

let inited = false

function initCloud() {
  if (!inited) {
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
    inited = true
  }
  return cloud
}

function getDb() { return initCloud().database() }
function getCommand() { return getDb().command }

function getTodayDate(date = new Date()) {
  const utc = date.getTime() + date.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const y = beijing.getFullYear()
  const m = String(beijing.getMonth() + 1).padStart(2, '0')
  const d = String(beijing.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function getYesterdayDate(date = new Date()) {
  return getTodayDate(new Date(date.getTime() - 24 * 3600000))
}

async function ensureUser(db, openid, profile = {}) {
  const res = await db.collection('users').where({ openid }).get()
  const now = new Date().toISOString()
  if (res.data.length > 0) return res.data[0]
  const data = {
    openid, nickName: profile.nickName || '新用户', avatarUrl: profile.avatarUrl || '',
    slogan: '', totalGroups: 0, totalCheckins: 0, totalEnergy: 0, badges: [],
    createdAt: now, updatedAt: now
  }
  const addRes = await db.collection('users').add({ data })
  return { _id: addRes._id, ...data }
}

async function findGroup(db, groupId) {
  const res = await db.collection('groups').where({ groupId }).limit(1).get()
  return res.data[0] || null
}

async function findGroupMember(db, groupId, openid) {
  const res = await db.collection('group_members')
    .where({ groupId, openid, status: 'active' }).limit(1).get()
  return res.data[0] || null
}

function shuffleArray(list) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

async function assignSupervisionsForCheckin(db, checkin, group) {
  const checkinId = checkin._id
  const { groupId, openid: targetOpenid, date } = checkin

  const exists = await db.collection('supervisions').where({ checkinId }).count()
  if (exists.total > 0) return { assigned: 0, reason: 'already_assigned' }

  const membersRes = await db.collection('group_members')
    .where({ groupId, status: 'active' }).get()
  const candidates = membersRes.data.filter((m) => m.openid !== targetOpenid)
  if (candidates.length === 0) return { assigned: 0, reason: 'no_candidates' }

  const picked = shuffleArray(candidates).slice(0, Math.min(2, candidates.length))
  const now = new Date().toISOString()
  const targetMember = membersRes.data.find((m) => m.openid === targetOpenid)

  for (const supervisor of picked) {
    const supRes = await db.collection('supervisions').add({
      data: {
        groupId, checkinId, targetOpenid,
        supervisorOpenid: supervisor.openid,
        judgment: null, comment: '', date,
        createdAt: now, judgedAt: null,
        expiredAt: `${date}T23:59:59.000Z`
      }
    })
    await db.collection('messages').add({
      data: {
        toOpenid: supervisor.openid, fromOpenid: targetOpenid, groupId,
        type: 'supervision',
        title: '有新的打卡待你监督',
        content: `「${targetMember?.nickName || '组员'}」在「${group.name}」提交了打卡，请确认是否有效`,
        relatedId: supRes._id, read: false, createdAt: now
      }
    })
  }
  return { assigned: picked.length }
}

async function applyValidCheckinStats(db, checkin) {
  const { groupId, openid, date } = checkin
  const now = new Date().toISOString()
  const member = await findGroupMember(db, groupId, openid)
  if (!member) return { applied: false, reason: 'no_member' }

  if (member.lastCheckinDate === date) {
    return { applied: false, reason: 'already_applied' }
  }

  const userRes = await db.collection('users').where({ openid }).get()
  const user = userRes.data[0] || {}
  let continuousDays = 1
  if (member.lastCheckinDate === getYesterdayDate(new Date(`${date}T12:00:00`))) {
    continuousDays = (member.continuousDays || 0) + 1
  }

  await db.collection('group_members').doc(member._id).update({
    data: {
      continuousDays,
      totalCheckins: (member.totalCheckins || 0) + 1,
      missedDays: 0,
      lastCheckinDate: date
    }
  })
  await db.collection('users').where({ openid }).update({
    data: { totalCheckins: (user.totalCheckins || 0) + 1, updatedAt: now }
  })
  return { applied: true, continuousDays }
}

async function markCheckinInvalid(db, checkin, failCount, passCount) {
  const now = new Date().toISOString()
  const group = await findGroup(db, checkin.groupId)
  await db.collection('checkins').doc(checkin._id).update({
    data: {
      status: CHECKIN_STATUS.INVALID,
      failCount,
      passCount: passCount || 0,
      validatedAt: now
    }
  })
  if (!group) return
  const baseMsg = {
    fromOpenid: 'system', groupId: checkin.groupId, type: 'supervision_result',
    relatedId: checkin._id, read: false, createdAt: now
  }
  await db.collection('messages').add({
    data: {
      ...baseMsg, toOpenid: group.leaderOpenid,
      title: '有打卡需要组长裁定',
      content: '组员打卡被判定存疑，请行使一票否决权'
    }
  })
  await db.collection('messages').add({
    data: {
      ...baseMsg, toOpenid: checkin.openid,
      title: '打卡审核未通过',
      content: '你的打卡未通过监督，等待组长最终裁定'
    }
  })
}

async function finalizeCheckinStatus(db, checkinId) {
  const checkinRes = await db.collection('checkins').doc(checkinId).get()
  const checkin = checkinRes.data
  if (!checkin || checkin.status !== CHECKIN_STATUS.PENDING) {
    return { changed: false, reason: 'not_pending' }
  }

  const supervisions = await db.collection('supervisions').where({ checkinId }).get()
  const items = supervisions.data
  if (items.length === 0) return { changed: false, reason: 'no_supervisions' }

  const judged = items.filter((s) => s.judgment !== null)
  const failCount = judged.filter((s) => s.judgment === 'fail').length
  const passCount = judged.filter((s) => s.judgment === 'pass').length

  if (failCount >= SUPERVISION_FAIL_THRESHOLD) {
    await markCheckinInvalid(db, checkin, failCount, passCount)
    return { changed: true, status: CHECKIN_STATUS.INVALID }
  }

  if (judged.length < items.length) {
    return { changed: false, reason: 'waiting', failCount, passCount }
  }

  const now = new Date().toISOString()
  if (failCount > passCount) {
    await markCheckinInvalid(db, checkin, failCount, passCount)
    return { changed: true, status: CHECKIN_STATUS.INVALID }
  }

  await db.collection('checkins').doc(checkinId).update({
    data: {
      status: CHECKIN_STATUS.VALID,
      validatedAt: now,
      passCount, failCount,
      supervisionCount: items.length
    }
  })
  await applyValidCheckinStats(db, checkin)
  await db.collection('messages').add({
    data: {
      toOpenid: checkin.openid, fromOpenid: 'system', groupId: checkin.groupId,
      type: 'supervision_result', title: '打卡审核通过',
      content: '你的打卡已通过组员监督确认',
      relatedId: checkinId, read: false, createdAt: now
    }
  })
  return { changed: true, status: CHECKIN_STATUS.VALID }
}

module.exports = {
  cloud, CHECKIN_TYPE, CHECKIN_STATUS, PUNISH_MODE, TREE_STATUS,
  SUPERVISION_FAIL_THRESHOLD,
  initCloud, getDb, getCommand, getTodayDate, getYesterdayDate,
  ensureUser, findGroup, findGroupMember,
  assignSupervisionsForCheckin, applyValidCheckinStats,
  markCheckinInvalid, finalizeCheckinStatus, shuffleArray
}
