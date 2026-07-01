const cloud = require('wx-server-sdk')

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

async function ensureUser(db, openid, profile = {}) {
  const res = await db.collection('users').where({ openid }).get()
  const now = new Date().toISOString()
  if (res.data.length > 0) return res.data[0]
  const data = {
    openid, nickName: profile.nickName || '新用户', avatarUrl: profile.avatarUrl || '',
    slogan: '', totalGroups: 0, totalCheckins: 0, totalEnergy: 0, badges: [],
    createdAt: now, updatedAt: now
  }
  await db.collection('users').add({ data })
  return data
}

async function findGroupMember(db, groupId, openid) {
  const res = await db.collection('group_members')
    .where({ groupId, openid, status: 'active' }).limit(1).get()
  return res.data[0] || null
}

module.exports = {
  cloud, initCloud, getDb, getCommand, ensureUser, findGroupMember
}
