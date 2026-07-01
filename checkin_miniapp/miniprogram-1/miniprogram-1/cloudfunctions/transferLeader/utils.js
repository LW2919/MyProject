const cloud = require('wx-server-sdk')

const CHECKIN_TYPE = {
  PHOTO: 'photo',
  TEXT: 'text',
  BUTTON: 'button'
}

const CHECKIN_STATUS = {
  PENDING: 'pending',
  VALID: 'valid',
  INVALID: 'invalid',
  VETOED: 'vetoed'
}

const PUNISH_MODE = {
  MILD: 'mild',
  FUN: 'fun',
  HARD: 'hard'
}

const TREE_STATUS = {
  GROWING: 'growing',
  MATURE: 'mature',
  WITHERED: 'withered'
}

const ENERGY_PERFECT_RATE = 10

let inited = false

function initCloud() {
  if (!inited) {
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
    inited = true
  }
  return cloud
}

function getDb() {
  return initCloud().database()
}

function getCommand() {
  return getDb().command
}

/** 北京时间 YYYY-MM-DD */
function getTodayDate(date = new Date()) {
  const utc = date.getTime() + date.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const y = beijing.getFullYear()
  const m = String(beijing.getMonth() + 1).padStart(2, '0')
  const d = String(beijing.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 前一天（北京时间） */
function getYesterdayDate(date = new Date()) {
  const yesterday = new Date(date.getTime() - 24 * 3600000)
  return getTodayDate(yesterday)
}

function calcTreeLevel(energy) {
  const value = Number(energy) || 0
  // ×3 新阈值：0-149→种子；150-449→嫩芽；450-899→小树苗；900-1499→成长树；1500-2399→开花树；2400+→共振大树
  if (value >= 2400) return 5
  if (value >= 1500) return 4
  if (value >= 900) return 3
  if (value >= 450) return 2
  if (value >= 150) return 1
  return 0
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i += 1) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

function generateGroupId() {
  return `g_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function parseTimeToMinutes(timeStr) {
  const [h, m] = String(timeStr || '00:00').split(':').map(Number)
  return h * 60 + m
}

function isInCheckinTimeRange(timeRange) {
  if (!timeRange || !timeRange.start || !timeRange.end) return true
  const now = new Date()
  const utc = now.getTime() + now.getTimezoneOffset() * 60000
  const beijing = new Date(utc + 8 * 3600000)
  const current = beijing.getHours() * 60 + beijing.getMinutes()
  const start = parseTimeToMinutes(timeRange.start)
  const end = parseTimeToMinutes(timeRange.end)
  if (start <= end) {
    return current >= start && current <= end
  }
  return current >= start || current <= end
}

function formatMemberAvatar(avatarUrl) {
  if (!avatarUrl) return '👤'
  if (avatarUrl.startsWith('cloud://') || avatarUrl.startsWith('http')) {
    return avatarUrl
  }
  return '👤'
}

async function ensureUser(db, openid, profile = {}) {
  const users = db.collection('users')
  const res = await users.where({ openid }).get()
  const now = new Date().toISOString()

  if (res.data.length > 0) {
    const user = res.data[0]
    const updates = {}
    if (profile.nickName && profile.nickName !== user.nickName) {
      updates.nickName = profile.nickName
    }
    if (profile.avatarUrl && profile.avatarUrl !== user.avatarUrl) {
      updates.avatarUrl = profile.avatarUrl
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = now
      await users.doc(user._id).update({ data: updates })
      return { ...user, ...updates }
    }
    return user
  }

  const data = {
    openid,
    nickName: profile.nickName || '新用户',
    avatarUrl: profile.avatarUrl || '',
    slogan: '',
    totalGroups: 0,
    totalCheckins: 0,
    totalEnergy: 0,
    badges: [],
    createdAt: now,
    updatedAt: now
  }
  const addRes = await users.add({ data })
  return { _id: addRes._id, ...data }
}

async function findGroup(db, groupId) {
  const res = await db.collection('groups').where({ groupId }).limit(1).get()
  return res.data[0] || null
}

async function findGroupMember(db, groupId, openid) {
  const res = await db.collection('group_members')
    .where({ groupId, openid, status: 'active' })
    .limit(1)
    .get()
  return res.data[0] || null
}

async function isCheckedInToday(db, groupId, openid, date = getTodayDate()) {
  const _ = getCommand()
  const res = await db.collection('checkins')
    .where({
      groupId,
      openid,
      date,
      status: _.in([CHECKIN_STATUS.VALID, CHECKIN_STATUS.PENDING])
    })
    .limit(1)
    .get()
  return res.data.length > 0
}

function isValidCheckinStatus(status) {
  return status === CHECKIN_STATUS.VALID || status === CHECKIN_STATUS.PENDING
}

const TREE_STAGE_LABELS = ['种子', '嫩芽', '小树苗', '成长树', '开花树', '共振大树']
const API_PUNISH_MODES = ['mild', 'donate', 'fun']
const DB_PUNISH_MODES = Object.values(PUNISH_MODE)

function isGroupLeader(group, openid) {
  return group && group.leaderOpenid === openid
}

/** 前端 donate 对应库内 hard */
function normalizePunishModeInput(mode) {
  const m = String(mode || '').toLowerCase()
  if (m === 'donate') return PUNISH_MODE.HARD
  if (DB_PUNISH_MODES.includes(m)) return m
  return null
}

function toApiPunishMode(mode) {
  if (mode === PUNISH_MODE.HARD) return 'donate'
  return mode
}

function getTreeStageLabel(level) {
  const idx = Number(level) || 0
  return TREE_STAGE_LABELS[idx] || '成长中'
}

/** 前端传 80 表示 80%，库内存 0.8 */
function witherThresholdToRate(threshold) {
  const n = Number(threshold)
  if (Number.isNaN(n)) return null
  if (n > 1) return Math.min(1, Math.max(0, n / 100))
  return Math.min(1, Math.max(0, n))
}

function rateToWitherThreshold(rate) {
  const r = Number(rate)
  if (Number.isNaN(r)) return 80
  return Math.round(r * 100)
}

function isGroupFull(group) {
  const max = group.maxMembers || 8
  return (group.memberCount || 0) >= max
}

async function findPendingJoinRequest(db, groupId, applicantOpenid) {
  const res = await db.collection('group_join_requests')
    .where({ groupId, applicantOpenid, status: 'pending' })
    .limit(1)
    .get()
  return res.data[0] || null
}

async function notifyLeaderJoinRequest(db, group, applicant) {
  const now = new Date().toISOString()
  await db.collection('messages').add({
    data: {
      toOpenid: group.leaderOpenid,
      fromOpenid: applicant.openid,
      groupId: group.groupId,
      type: 'join_request',
      title: '新的加入申请',
      content: `${applicant.nickName || '新用户'} 申请加入「${group.name}」`,
      relatedId: applicant.openid,
      read: false,
      createdAt: now
    }
  })
}

/** 将用户加入小组（新建或恢复 inactive 记录） */
async function addActiveMemberToGroup(db, group, user, openid) {
  const _ = getCommand()
  const now = new Date().toISOString()
  const groupId = group.groupId

  const existing = await findGroupMember(db, groupId, openid)
  if (existing) {
    return { alreadyMember: true, groupId, groupName: group.name }
  }

  const leftRecord = await db.collection('group_members')
    .where({ groupId, openid, status: _.neq('active') })
    .limit(1)
    .get()

  if (leftRecord.data.length > 0) {
    await db.collection('group_members').doc(leftRecord.data[0]._id).update({
      data: {
        status: 'active',
        role: 'member',
        nickName: user.nickName,
        avatarUrl: user.avatarUrl,
        continuousDays: 0,
        missedDays: 0,
        joinedAt: now,
        leftAt: null
      }
    })
  } else {
    await db.collection('group_members').add({
      data: {
        groupId,
        openid,
        role: 'member',
        nickName: user.nickName,
        avatarUrl: user.avatarUrl,
        continuousDays: 0,
        totalCheckins: 0,
        missedDays: 0,
        lastCheckinDate: '',
        status: 'active',
        joinedAt: now,
        leftAt: null
      }
    })

    await db.collection('users').where({ openid }).update({
      data: {
        totalGroups: _.inc(1),
        updatedAt: now
      }
    })
  }

  await db.collection('groups').where({ groupId }).update({
    data: {
      memberCount: _.inc(1),
      updatedAt: now
    }
  })

  return { alreadyMember: false, groupId, groupName: group.name, inviteCode: group.inviteCode }
}

module.exports = {
  cloud,
  CHECKIN_TYPE,
  CHECKIN_STATUS,
  PUNISH_MODE,
  TREE_STATUS,
  ENERGY_PERFECT_RATE,
  initCloud,
  getDb,
  getCommand,
  getTodayDate,
  getYesterdayDate,
  calcTreeLevel,
  generateInviteCode,
  generateGroupId,
  isInCheckinTimeRange,
  formatMemberAvatar,
  ensureUser,
  findGroup,
  findGroupMember,
  isCheckedInToday,
  isValidCheckinStatus,
  TREE_STAGE_LABELS,
  API_PUNISH_MODES,
  isGroupLeader,
  normalizePunishModeInput,
  toApiPunishMode,
  getTreeStageLabel,
  witherThresholdToRate,
  rateToWitherThreshold,
  isGroupFull,
  findPendingJoinRequest,
  notifyLeaderJoinRequest,
  addActiveMemberToGroup
}
