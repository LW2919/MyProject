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

const ENERGY_PERFECT_RATE = 100
// 全员打卡时的额外能量奖励
const ENERGY_PERFECT_BONUS = 20
// 树木成熟所需的总能量阈值
const TREE_MATURE_THRESHOLD = 2400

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

// 根据能量获取形态代码
function calcTreeStage(energy) {
  const value = Number(energy) || 0
  if (value >= 2400) return 'mature'
  if (value >= 1500) return 'flowering'
  if (value >= 900) return 'growing'
  if (value >= 450) return 'seedling'
  if (value >= 150) return 'sprout'
  return 'seed'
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

module.exports = {
  cloud,
  CHECKIN_TYPE,
  CHECKIN_STATUS,
  PUNISH_MODE,
  TREE_STATUS,
  ENERGY_PERFECT_RATE,
  ENERGY_PERFECT_BONUS,
  TREE_MATURE_THRESHOLD,
  initCloud,
  getDb,
  getCommand,
  getTodayDate,
  getYesterdayDate,
  calcTreeLevel,
  calcTreeStage,
  generateInviteCode,
  generateGroupId,
  isInCheckinTimeRange,
  formatMemberAvatar,
  ensureUser,
  findGroup,
  findGroupMember,
  isCheckedInToday,
  isValidCheckinStatus
}
