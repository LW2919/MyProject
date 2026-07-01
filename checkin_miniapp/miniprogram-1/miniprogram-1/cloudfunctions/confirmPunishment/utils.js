const cloud = require('wx-server-sdk')

const PUNISH_MODE = { MILD: 'mild', FUN: 'fun', HARD: 'hard' }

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

function shuffleArray(list) {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

async function ensureUser(db, openid) {
  const res = await db.collection('users').where({ openid }).get()
  return res.data[0] || null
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

async function getPunishmentById(db, punishmentId) {
  const res = await db.collection('punishments').doc(punishmentId).get()
  return res.data || null
}

module.exports = {
  cloud, PUNISH_MODE, initCloud, getDb, getCommand,
  shuffleArray, ensureUser, findGroup, findGroupMember, getPunishmentById
}
