const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_FILE = process.env.GZW_DB_PATH || path.join(__dirname, '..', '..', 'data', 'bot.sqlite');
const DB_DIR = path.dirname(DB_FILE);
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const MAX_CHECK_BYTES = 256 * 1024 * 1024; // DB lớn hơn mức này thì bỏ qua quick_check để không làm chậm khởi động
const KEEP_QUARANTINED = 3;
const isCorruption = (err) => /^SQLITE_(CORRUPT|NOTADB)/.test(String((err && err.code) || ''));

/** Mở DB và kiểm tra nhanh tính toàn vẹn. Ném lỗi (đã đóng handle) nếu file hỏng. */
function openChecked() {
  const handle = new Database(DB_FILE);
  try {
    handle.pragma('journal_mode = WAL');
    let size = 0;
    try { size = fs.statSync(DB_FILE).size; } catch { /* file vừa tạo */ }
    if (size <= MAX_CHECK_BYTES) {
      const verdict = handle.pragma('quick_check', { simple: true });
      if (verdict !== 'ok') {
        const err = new Error(`SQLite quick_check báo lỗi: ${verdict}`);
        err.code = 'SQLITE_CORRUPT';
        throw err;
      }
    }
    return handle;
  } catch (err) {
    try { handle.close(); } catch { /* bỏ qua */ }
    throw err;
  }
}

/** Chỉ tự cách ly DB hỏng khi đã có backup trên Discord để khôi phục, nếu không thì giữ nguyên file cho người dùng xử lý. */
function backupAvailable() {
  try { return Boolean(require('../monitor/backup').enabled()); } catch { return false; }
}

/** Đổi tên file DB hỏng (kèm -wal/-shm) sang `<file>.corrupt-<thời gian>`, giữ lại vài bản gần nhất để điều tra. */
function quarantine() {
  const target = `${DB_FILE}.corrupt-${Date.now()}`;
  fs.renameSync(DB_FILE, target);
  for (const ext of ['-wal', '-shm']) {
    try { fs.renameSync(`${DB_FILE}${ext}`, `${target}${ext}`); } catch { /* không có thì thôi */ }
  }
  try {
    const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${escapeRe(path.basename(DB_FILE))}\\.corrupt-\\d+$`);
    const olds = fs.readdirSync(DB_DIR).filter((f) => pattern.test(f)).sort();
    for (const f of olds.slice(0, Math.max(0, olds.length - KEEP_QUARANTINED))) {
      for (const ext of ['', '-wal', '-shm']) fs.rmSync(path.join(DB_DIR, f + ext), { force: true });
    }
  } catch { /* dọn dẹp không quan trọng */ }
  return target;
}

let quarantinedFile = null;
let db;
try {
  db = openChecked();
} catch (err) {
  if (!isCorruption(err)) throw err;
  if (!backupAvailable()) {
    process.stderr.write(`[database] File dữ liệu bị hỏng (${err.message}) và chưa bật backup qua webhook nên bot KHÔNG tự xoá/đổi tên file. Hãy khôi phục ${DB_FILE} từ bản sao, hoặc đặt ERROR_WEBHOOK_URL để bot tự khôi phục từ backup.\n`);
    throw err;
  }
  quarantinedFile = quarantine();
  process.stderr.write(`[database] File dữ liệu bị hỏng (${err.message}). Đã chuyển sang ${path.basename(quarantinedFile)} và tạo DB mới, bot sẽ nạp lại dữ liệu từ backup trên Discord.\n`);
  db = openChecked();
}

db.pragma('synchronous = NORMAL');           // an toàn với WAL, nhanh hơn FULL và ít kẹt I/O hơn
db.pragma('journal_size_limit = 67108864');  // file WAL không phình quá ~64MB sau khi checkpoint
db.pragma('temp_store = MEMORY');            // bảng tạm / sắp xếp chạy thẳng trong RAM (giảm giật I/O)
db.pragma('cache_size = -16000');            // cache ~16MB trang SQLite trong RAM cho Node 25
db.pragma('busy_timeout = 5000');            // tự chờ tối đa 5s nếu có truy vấn song song, tránh SQLITE_BUSY
try { db.pragma('mmap_size = 67108864'); } catch { /* bỏ qua nếu filesystem không hỗ trợ mmap */ }
try { db.pragma('wal_autocheckpoint = 1000'); } catch { /* bỏ qua */ }
db.quarantinedFile = quarantinedFile;

const walTimer = setInterval(() => {
  if (!db.open) return;
  try { db.pragma('wal_checkpoint(PASSIVE)'); } catch { /* bỏ qua khi DB bận */ }
}, 15 * 60_000);
walTimer.unref();

/** Checkpoint WAL rồi đóng DB. Gọi ở bước cuối của quá trình tắt bot; gọi nhiều lần cũng an toàn. */
db.closeSafely = function closeSafely() {
  clearInterval(walTimer);
  if (!db.open) return;
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* DB đang bận thì bỏ qua, WAL vẫn an toàn */ }
  try { db.close(); } catch { /* bỏ qua */ }
};

db.exec(`
  CREATE TABLE IF NOT EXISTS quote_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT,
    messageId TEXT,
    authorId TEXT NOT NULL,
    quoterId TEXT NOT NULL,
    data TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS levels (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 0,
    lastMessageAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS chat_activity (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    messageCount INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS chat_activity_periods (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    periodType TEXT NOT NULL CHECK (periodType IN ('day', 'week')),
    periodKey TEXT NOT NULL,
    messageCount INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, periodType, periodKey)
  );
  CREATE TABLE IF NOT EXISTS voice_totals (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    totalMs INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS voice_activity_periods (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    periodType TEXT NOT NULL CHECK (periodType IN ('day', 'week')),
    periodKey TEXT NOT NULL,
    totalMs INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, periodType, periodKey)
  );
  CREATE TABLE IF NOT EXISTS voice_sessions (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    joinedAt INTEGER NOT NULL,
    lastHeartbeatAt INTEGER NOT NULL,
    periodizedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS werewolf_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    gameChannelId TEXT,
    hostId TEXT NOT NULL,
    lobbyMessageId TEXT,
    phase TEXT NOT NULL DEFAULT 'lobby' CHECK (phase IN ('lobby', 'night', 'day', 'finished')),
    status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'active', 'finished', 'cancelled')),
    round INTEGER NOT NULL DEFAULT 0,
    phaseEndsAt INTEGER,
    lastEventText TEXT,
    createdAt INTEGER NOT NULL,
    startedAt INTEGER,
    updatedAt INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_werewolf_active_channel
    ON werewolf_games (guildId, channelId) WHERE status IN ('lobby', 'active');
  CREATE TABLE IF NOT EXISTS werewolf_players (
    gameId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'pending',
    alive INTEGER NOT NULL DEFAULT 1,
    witchSaveUsed INTEGER NOT NULL DEFAULT 0,
    witchPoisonUsed INTEGER NOT NULL DEFAULT 0,
    hunterTargetId TEXT,
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (gameId, userId)
  );
  CREATE TABLE IF NOT EXISTS werewolf_actions (
    gameId INTEGER NOT NULL,
    round INTEGER NOT NULL,
    phase TEXT NOT NULL CHECK (phase IN ('night', 'day')),
    userId TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('kill', 'inspect', 'protect', 'vote', 'save', 'poison', 'aim', 'skip')),
    targetId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (gameId, round, phase, userId)
  );
  CREATE TABLE IF NOT EXISTS werewolf_settings (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    panelMessageId TEXT,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS warnings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    moderatorId TEXT NOT NULL,
    reason TEXT,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS guild_settings (
    guildId TEXT PRIMARY KEY,
    logChannelId TEXT,
    welcomeChannelId TEXT,
    autoRoleId TEXT
  );

  CREATE TABLE IF NOT EXISTS noitu_channels (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'bot' CHECK (mode IN ('bot', 'pvp')),
    word TEXT,
    history TEXT NOT NULL DEFAULT '[]',
    lastPlayerId TEXT,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS noitu_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    totalWords INTEGER NOT NULL DEFAULT 0,
    currentStreak INTEGER NOT NULL DEFAULT 0,
    bestStreak INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW CORE =====
  CREATE TABLE IF NOT EXISTS wallets (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    streak INTEGER NOT NULL DEFAULT 0,
    lastDailyDay INTEGER NOT NULL DEFAULT -1,
    lastPlayAt INTEGER NOT NULL DEFAULT 0,
    equippedTitle TEXT,
    equippedFrame TEXT,
    PRIMARY KEY (guildId, userId)
  );

  -- Sổ cái: mọi lần cộng/trừ coin đều được ghi lại (không sửa, không xoá)
  CREATE TABLE IF NOT EXISTS coin_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balanceAfter INTEGER NOT NULL,
    source TEXT NOT NULL,
    reason TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ledger_user ON coin_ledger (guildId, userId, createdAt);

  CREATE TABLE IF NOT EXISTS inventory (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    itemId TEXT NOT NULL,
    acquiredAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, itemId)
  );

  CREATE TABLE IF NOT EXISTS daily_plans (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    dayKey INTEGER NOT NULL,
    title TEXT NOT NULL,
    timeSlot TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'missed')),
    remindedAt INTEGER,
    completedAt INTEGER,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, dayKey, title)
  );
  CREATE INDEX IF NOT EXISTS idx_daily_plan_reminder ON daily_plans (status, dayKey, timeSlot);

  CREATE TABLE IF NOT EXISTS pets (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    species TEXT NOT NULL,
    name TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    hunger INTEGER NOT NULL DEFAULT 100,
    happiness INTEGER NOT NULL DEFAULT 100,
    lastTickAt INTEGER NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS gacha_pulls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    bannerId TEXT NOT NULL,
    rewardType TEXT NOT NULL,
    rewardId TEXT,
    rarity TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS afk_states (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    message TEXT,
    startedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS afk_pings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    fromId TEXT NOT NULL,
    fromName TEXT NOT NULL,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    messageId TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_afk_pings_user ON afk_pings (userId, id);

  CREATE TABLE IF NOT EXISTS role_shop_items (
    guildId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    price INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, roleId)
  );

  CREATE TABLE IF NOT EXISTS quest_progress (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    questId TEXT NOT NULL,
    periodKey INTEGER NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, questId, periodKey)
  );

  CREATE TABLE IF NOT EXISTS achievements (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    achievementId TEXT NOT NULL,
    earnedAt INTEGER NOT NULL,
    grantedBy TEXT,
    PRIMARY KEY (guildId, userId, achievementId)
  );
`);

const afkCols = db.prepare('PRAGMA table_info(afk_states)').all().map((column) => column.name);
if (!afkCols.includes('visibility')) {
  db.exec("ALTER TABLE afk_states ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'");
}

const noituStatsCols = db.prepare('PRAGMA table_info(noitu_stats)').all().map((column) => column.name);
if (!noituStatsCols.includes('currentStreak')) {
  db.exec('ALTER TABLE noitu_stats ADD COLUMN currentStreak INTEGER NOT NULL DEFAULT 0');
}

const guildSettingsCols = db.prepare('PRAGMA table_info(guild_settings)').all().map((column) => column.name);
if (!guildSettingsCols.includes('welcomeMessage')) {
  db.exec('ALTER TABLE guild_settings ADD COLUMN welcomeMessage TEXT');
}
if (!guildSettingsCols.includes('welcomeTitle')) {
  db.exec('ALTER TABLE guild_settings ADD COLUMN welcomeTitle TEXT');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS social_settings (
    guildId TEXT PRIMARY KEY,
    confessionChannelId TEXT NOT NULL,
    tinderChannelId TEXT NOT NULL,
    feedbackChannelId TEXT,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dating_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    age INTEGER NOT NULL CHECK (age >= 18),
    bio TEXT NOT NULL,
    lookingFor TEXT NOT NULL CHECK (lookingFor IN ('friendship', 'dating', 'both')),
    enabled INTEGER NOT NULL DEFAULT 1,
    consentedAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS dating_swipes (
    guildId TEXT NOT NULL,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('like', 'pass')),
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, fromUserId, toUserId),
    CHECK (fromUserId != toUserId)
  );

  CREATE TABLE IF NOT EXISTS dating_matches (
    guildId TEXT NOT NULL,
    userA TEXT NOT NULL,
    userB TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userA, userB),
    CHECK (userA < userB)
  );
  CREATE TABLE IF NOT EXISTS dating_match_queue (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    queuedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS dating_match_chats (
    guildId TEXT NOT NULL,
    userA TEXT NOT NULL,
    userB TEXT NOT NULL,
    threadId TEXT,
    status TEXT NOT NULL DEFAULT 'creating' CHECK (status IN ('creating', 'active', 'failed', 'ended')),
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userA, userB),
    CHECK (userA < userB)
  );
  CREATE INDEX IF NOT EXISTS idx_dating_profiles_enabled ON dating_profiles (guildId, enabled, updatedAt);
  CREATE INDEX IF NOT EXISTS idx_dating_swipes_target ON dating_swipes (guildId, toUserId, action);

  CREATE TABLE IF NOT EXISTS dating_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    url TEXT,
    mimeType TEXT,
    fileName TEXT,
    imageData BLOB,
    caption TEXT NOT NULL DEFAULT '',
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_dating_photos_user ON dating_photos (guildId, userId, sortOrder, id);

  CREATE TABLE IF NOT EXISTS confessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    seq INTEGER NOT NULL,
    topic TEXT NOT NULL DEFAULT 'general',
    content TEXT NOT NULL,
    authorTag TEXT,
    channelId TEXT NOT NULL,
    messageId TEXT,
    threadId TEXT,
    likesCount INTEGER NOT NULL DEFAULT 0,
    repliesCount INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    UNIQUE (guildId, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_confessions_guild_seq ON confessions (guildId, seq);

  CREATE TABLE IF NOT EXISTS confession_likes (
    confessionId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (confessionId, userId)
  );
`);

const datingProfileCols = db.prepare('PRAGMA table_info(dating_profiles)').all().map((c) => c.name);
if (!datingProfileCols.includes('gender')) db.exec("ALTER TABLE dating_profiles ADD COLUMN gender TEXT NOT NULL DEFAULT 'other'");
if (!datingProfileCols.includes('preference')) db.exec("ALTER TABLE dating_profiles ADD COLUMN preference TEXT NOT NULL DEFAULT 'all'");
if (!datingProfileCols.includes('interests')) db.exec("ALTER TABLE dating_profiles ADD COLUMN interests TEXT NOT NULL DEFAULT ''");
if (!datingProfileCols.includes('nickname')) db.exec('ALTER TABLE dating_profiles ADD COLUMN nickname TEXT');
if (!datingProfileCols.includes('location')) db.exec("ALTER TABLE dating_profiles ADD COLUMN location TEXT NOT NULL DEFAULT ''");
if (!datingProfileCols.includes('isPublished')) db.exec('ALTER TABLE dating_profiles ADD COLUMN isPublished INTEGER NOT NULL DEFAULT 0');
if (!datingProfileCols.includes('publishedMessageId')) db.exec('ALTER TABLE dating_profiles ADD COLUMN publishedMessageId TEXT');
if (!datingProfileCols.includes('publishedChannelId')) db.exec('ALTER TABLE dating_profiles ADD COLUMN publishedChannelId TEXT');
if (!datingProfileCols.includes('publishedAt')) db.exec('ALTER TABLE dating_profiles ADD COLUMN publishedAt INTEGER');
if (!datingProfileCols.includes('profileNo')) db.exec('ALTER TABLE dating_profiles ADD COLUMN profileNo INTEGER');

const datingSwipeCols = db.prepare('PRAGMA table_info(dating_swipes)').all().map((c) => c.name);
if (!datingSwipeCols.includes('isSuper')) db.exec('ALTER TABLE dating_swipes ADD COLUMN isSuper INTEGER NOT NULL DEFAULT 0');

for (const table of [
  'donation_transactions', 'donation_orders', 'donation_settings', 'payment_events', 'payment_orders', 'tickets',
  'christmas_profiles', 'christmas_advent', 'christmas_trees', 'christmas_secret_santa', 'christmas_panels',
  'christmas_bosses', 'christmas_wishes', 'christmas_wish_blessings', 'christmas_noel_claims', 'christmas_noel_announced'
]) {
  db.exec(`DROP TABLE IF EXISTS ${table}`);
}

// ===== Migration: idempotency cho sổ cái (refId) =====
const ledgerCols = db.prepare("PRAGMA table_info(coin_ledger)").all().map((c) => c.name);
if (!ledgerCols.includes('refId')) db.exec('ALTER TABLE coin_ledger ADD COLUMN refId TEXT');

db.exec(`
  -- Mỗi (source, refId) chỉ được ghi 1 lần -> chống cộng thưởng trùng (vd. cùng một đơn nạp coin)
  CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_ref ON coin_ledger (source, refId) WHERE refId IS NOT NULL;

  -- Sổ cái bất biến: không cho UPDATE/DELETE. Sửa sai = tạo bút toán điều chỉnh mới.
  CREATE TRIGGER IF NOT EXISTS trg_ledger_no_update BEFORE UPDATE ON coin_ledger
    BEGIN SELECT RAISE(ABORT, 'coin_ledger là bất biến'); END;
  CREATE TRIGGER IF NOT EXISTS trg_ledger_no_delete BEFORE DELETE ON coin_ledger
    BEGIN SELECT RAISE(ABORT, 'coin_ledger là bất biến'); END;

  -- ===== GZW Management (nhân sự, xử phạt, kháng nghị, báo cáo, sự kiện) =====
CREATE TABLE IF NOT EXISTS appeals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    caseId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending | accepted | denied
    reviewerId TEXT,
    reviewNote TEXT,
    createdAt INTEGER NOT NULL,
    reviewedAt INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_appeal_one ON appeals (caseId) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS event_signups (
    eventId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    team INTEGER,
    checkedIn INTEGER NOT NULL DEFAULT 0,
    placement INTEGER,
    rewarded INTEGER NOT NULL DEFAULT 0,
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (eventId, userId)
  );

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    startsAt INTEGER NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 0,     -- 0 = không giới hạn
    status TEXT NOT NULL DEFAULT 'open',     -- open | finished | cancelled
    rewardBudget INTEGER NOT NULL DEFAULT 0,
    rewardSpent INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT NOT NULL,
    channelId TEXT,
    messageId TEXT,
    createdAt INTEGER NOT NULL
  );

CREATE TABLE IF NOT EXISTS member_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    kind TEXT NOT NULL,                      -- join | leave
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_memberlog ON member_log (guildId, createdAt);

CREATE TABLE IF NOT EXISTS member_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    authorId TEXT NOT NULL,
    note TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

CREATE TABLE IF NOT EXISTS mod_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    modId TEXT NOT NULL,
    type TEXT NOT NULL,               -- warn | timeout | kick | ban | unban
    reason TEXT,
    durationMs INTEGER,
    revoked INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cases_user ON mod_cases (guildId, userId);

CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    reporterId TEXT NOT NULL,
    targetId TEXT NOT NULL,
    reason TEXT NOT NULL,
    link TEXT,
    status TEXT NOT NULL DEFAULT 'open',     -- open | claimed | resolved | dismissed
    handlerId TEXT,
    messageId TEXT,
    channelId TEXT,
    createdAt INTEGER NOT NULL,
    closedAt INTEGER
  );

CREATE TABLE IF NOT EXISTS staff_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    assigneeId TEXT NOT NULL,
    assignerId TEXT NOT NULL,
    title TEXT NOT NULL,
    dueAt INTEGER,
    status TEXT NOT NULL DEFAULT 'open',     -- open | done
    createdAt INTEGER NOT NULL,
    doneAt INTEGER
  );

  -- ===== Booster Appreciation =====
  CREATE TABLE IF NOT EXISTS boost_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    messageId TEXT NOT NULL UNIQUE,   -- ID tin nhắn hệ thống của Discord -> chống ghi trùng
    status TEXT NOT NULL,             -- REWARDED | PENDING (chưa có chính sách thưởng, chờ admin) | LINKED (cùng một sự kiện đã tính)
    coins INTEGER NOT NULL DEFAULT 0,
    approvedBy TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_boost_user ON boost_events (guildId, userId, createdAt);

`);

// ===== Booster status (theo dõi đang boost / đã ngừng) =====
db.exec(`
  -- Chính sách thưởng Boost do admin cấu hình (ghi đè giá trị mặc định trong config)
  CREATE TABLE IF NOT EXISTS booster_policy (
    guildId TEXT PRIMARY KEY,
    coinsPerBoost INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updatedBy TEXT,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS booster_status (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    since INTEGER NOT NULL,
    endedAt INTEGER,
    PRIMARY KEY (guildId, userId)
  );
`);

// ===== GZW Tournament =====
db.exec(`
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    game TEXT NOT NULL,
    format TEXT NOT NULL DEFAULT 'single_elimination',
    teamSize INTEGER NOT NULL DEFAULT 1,
    maxEntrants INTEGER NOT NULL,
    registerUntil INTEGER NOT NULL,
    startsAt INTEGER,
    schedule TEXT,
    rules TEXT NOT NULL,
    winCondition TEXT NOT NULL,
    coinPrizes TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'DRAFT',   -- DRAFT | OPEN | RUNNING | FINISHED | CANCELLED
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    finishedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_tour_guild ON tournaments (guildId, status);

  CREATE TABLE IF NOT EXISTS tournament_entrants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournamentId INTEGER NOT NULL,
    name TEXT NOT NULL,
    captainId TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS uq_entrant_name ON tournament_entrants (tournamentId, name COLLATE NOCASE);

  -- Một người chỉ ở một đội trong cùng một giải
  CREATE TABLE IF NOT EXISTS tournament_members (
    tournamentId INTEGER NOT NULL,
    entrantId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    PRIMARY KEY (tournamentId, userId)
  );

  CREATE TABLE IF NOT EXISTS tournament_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournamentId INTEGER NOT NULL,
    round INTEGER NOT NULL,
    idx INTEGER NOT NULL,
    entrantA INTEGER,
    entrantB INTEGER,
    scoreA INTEGER,
    scoreB INTEGER,
    winnerId INTEGER,
    status TEXT NOT NULL,   -- WAITING | PENDING | REPORTED | DISPUTED | DONE | BYE
    reportedBy TEXT,
    evidence TEXT,
    note TEXT,
    approvedBy TEXT,
    updatedAt INTEGER NOT NULL,
    UNIQUE (tournamentId, round, idx)
  );

  CREATE TABLE IF NOT EXISTS tournament_placements (
    tournamentId INTEGER NOT NULL,
    entrantId INTEGER NOT NULL,
    placement INTEGER NOT NULL,
    PRIMARY KEY (tournamentId, entrantId)
  );

  -- Coin đã trao: mỗi người một lần cho mỗi giải (UNIQUE) + refId trong coin_ledger
  CREATE TABLE IF NOT EXISTS tournament_payouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournamentId INTEGER NOT NULL,
    entrantId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    placement INTEGER NOT NULL,
    coins INTEGER NOT NULL,
    approvedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    UNIQUE (tournamentId, userId)
  );

  -- Giải thưởng TIỀN MẶT: chỉ ghi nhận trạng thái, bot KHÔNG chuyển tiền, không nằm trong ví coin
  CREATE TABLE IF NOT EXISTS tournament_cash_prizes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournamentId INTEGER NOT NULL,
    placement INTEGER NOT NULL,
    amountVnd INTEGER NOT NULL,
    description TEXT,
    recipientEntrantId INTEGER,
    status TEXT NOT NULL DEFAULT 'PLANNED', -- PLANNED | BUDGET_CONFIRMED | RECIPIENT_CONFIRMED | PAID | CANCELLED
    createdBy TEXT NOT NULL,
    budgetBy TEXT,
    recipientBy TEXT,
    paidBy TEXT,
    note TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tournament_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournamentId INTEGER NOT NULL,
    action TEXT NOT NULL,
    actorId TEXT,
    detail TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tour_audit ON tournament_audit (tournamentId, id);
`);

// ===== GZW CORE: Upgrade / Game Hub / Gift / Safety (gộp từ nhánh v2_1) =====
db.exec(`
  -- ===== GZW CORE: giai đoạn 2 (Upgrade) / 3 (Game Hub) / 4 (Gift) =====
  CREATE TABLE IF NOT EXISTS upgrades (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    upgradeId TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, upgradeId)
  );

  -- Nhật ký thao tác quản trị / nhạy cảm (chỉ thêm, không sửa, không xoá)
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    actorId TEXT NOT NULL,
    action TEXT NOT NULL,
    targetId TEXT,
    detail TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_guild ON audit_logs (guildId, id);

  -- Giao dịch tặng coin / vật phẩm giữa thành viên (mã tra cứu = txId)
  CREATE TABLE IF NOT EXISTS transfers (
    txId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    fromId TEXT NOT NULL,
    toId TEXT NOT NULL,
    kind TEXT NOT NULL,          -- coin | item
    amount INTEGER NOT NULL DEFAULT 0,
    itemId TEXT,
    context TEXT,                -- gift | transfer | spectator
    note TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfers (guildId, fromId, createdAt);
  CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfers (guildId, toId, createdAt);

  -- Admin tạm dừng một module khi có sự cố / nghi gian lận
  CREATE TABLE IF NOT EXISTS module_pauses (
    guildId TEXT NOT NULL,
    module TEXT NOT NULL,
    reason TEXT,
    pausedBy TEXT,
    pausedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, module)
  );

  -- Thành viên tự tạm dừng tham gia game/tặng coin (không huỷ sớm được)
  CREATE TABLE IF NOT EXISTS self_pauses (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    until INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS game_matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    messageId TEXT,
    game TEXT NOT NULL,
    p1 TEXT NOT NULL,
    p2 TEXT NOT NULL,
    status TEXT NOT NULL,        -- waiting | playing | finished | aborted
    score1 INTEGER NOT NULL DEFAULT 0,
    score2 INTEGER NOT NULL DEFAULT 0,
    winnerId TEXT,
    rewarded INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    endedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_matches_guild ON game_matches (guildId, status);

  -- Lượt xem: dự đoán miễn phí (không đặt coin) và cổ vũ
  CREATE TABLE IF NOT EXISTS spectator_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matchId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    kind TEXT NOT NULL,          -- predict | cheer
    value TEXT,                  -- predict: userId được chọn | cheer: emoji
    correct INTEGER,             -- predict: 1/0 sau khi trận kết thúc
    createdAt INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_predict_once ON spectator_actions (matchId, userId) WHERE kind = 'predict';
`);

// ===== Community: giveaway / suggestion / reaction role / sinh nhật (HQMT • GZW Team) =====
db.exec(`
  CREATE TABLE IF NOT EXISTS giveaways (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    messageId TEXT,
    prize TEXT NOT NULL,
    winners INTEGER NOT NULL DEFAULT 1,
    hostId TEXT NOT NULL,
    endsAt INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'RUNNING',   -- RUNNING | ENDED | CANCELLED
    winnerIds TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_giveaway_status ON giveaways (status, endsAt);
  CREATE TABLE IF NOT EXISTS giveaway_entries (
    giveawayId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    PRIMARY KEY (giveawayId, userId)
  );

  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    content TEXT NOT NULL,
    channelId TEXT,
    messageId TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',      -- OPEN | APPROVED | DENIED
    decidedBy TEXT,
    note TEXT,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reaction_roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    messageId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    label TEXT NOT NULL,
    UNIQUE (messageId, roleId)
  );

  CREATE TABLE IF NOT EXISTS pickrole_panels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    panelKey TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'multi',
    color TEXT NOT NULL DEFAULT '#8b5cf6',
    footer TEXT NOT NULL DEFAULT '',
    imageUrl TEXT,
    thumbnailUrl TEXT,
    showRemoveBtn INTEGER NOT NULL DEFAULT 1,
    removeLabel TEXT NOT NULL DEFAULT 'Gỡ Role đã chọn',
    channelId TEXT,
    messageId TEXT,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    UNIQUE (guildId, panelKey)
  );

  CREATE TABLE IF NOT EXISTS pickrole_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    panelId INTEGER NOT NULL,
    roleId TEXT NOT NULL,
    label TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    style TEXT NOT NULL DEFAULT 'Primary',
    description TEXT NOT NULL DEFAULT '',
    sortOrder INTEGER NOT NULL DEFAULT 0,
    UNIQUE (panelId, roleId)
  );
  CREATE INDEX IF NOT EXISTS idx_pickrole_items_panel ON pickrole_items (panelId, sortOrder);

  CREATE TABLE IF NOT EXISTS discord_quest_notify_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    channelId TEXT,
    roleId TEXT,
    lastCheckedAt INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS discord_quest_notify_sent (
    guildId TEXT NOT NULL,
    questId TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    sentAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, questId)
  );

  CREATE TABLE IF NOT EXISTS ai_chat_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    channelId TEXT,
    replyOnMention INTEGER NOT NULL DEFAULT 1,
    modelTier TEXT NOT NULL DEFAULT 'auto',
    persona TEXT NOT NULL DEFAULT '',
    totalReplies INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS ai_chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    authorName TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_chat_history_chan ON ai_chat_history (guildId, channelId, id);

  CREATE TABLE IF NOT EXISTS level_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    announceChannelId TEXT,
    announceMessage TEXT NOT NULL DEFAULT '',
    xpMin INTEGER NOT NULL DEFAULT 15,
    xpMax INTEGER NOT NULL DEFAULT 25,
    cooldownSec INTEGER NOT NULL DEFAULT 45,
    voiceXpPerMin INTEGER NOT NULL DEFAULT 10,
    stackRoles INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS level_rewards (
    guildId TEXT NOT NULL,
    level INTEGER NOT NULL,
    roleId TEXT NOT NULL,
    PRIMARY KEY (guildId, level)
  );

  CREATE TABLE IF NOT EXISTS level_boosters (
    guildId TEXT NOT NULL,
    targetType TEXT NOT NULL,
    targetId TEXT NOT NULL,
    multiplier REAL NOT NULL DEFAULT 1.5,
    PRIMARY KEY (guildId, targetType, targetId)
  );

  CREATE TABLE IF NOT EXISTS level_card_prefs (
    userId TEXT PRIMARY KEY,
    theme TEXT NOT NULL DEFAULT 'kosmos',
    accentColor TEXT NOT NULL DEFAULT '#8b5cf6',
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS receptionist_settings (
    guildId TEXT PRIMARY KEY,
    roleId TEXT NOT NULL DEFAULT '1539505224304037999',
    welcomeChannelId TEXT,
    minDailyMessages INTEGER NOT NULL DEFAULT 15,
    minDailyWelcomes INTEGER NOT NULL DEFAULT 3,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS receptionist_roster (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    addedBy TEXT NOT NULL DEFAULT '0',
    joinedAt INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS receptionist_activity (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    dateKey TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0,
    welcomes INTEGER NOT NULL DEFAULT 0,
    replies INTEGER NOT NULL DEFAULT 0,
    lastActiveAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, dateKey)
  );
  CREATE INDEX IF NOT EXISTS idx_receptionist_act_lookup ON receptionist_activity (guildId, dateKey, userId);

  CREATE TABLE IF NOT EXISTS receptionist_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    title TEXT NOT NULL,
    taskType TEXT NOT NULL DEFAULT 'manual',
    targetCount INTEGER NOT NULL DEFAULT 1,
    period TEXT NOT NULL DEFAULT 'day',
    active INTEGER NOT NULL DEFAULT 1,
    createdBy TEXT NOT NULL DEFAULT '0',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS receptionist_task_completions (
    guildId TEXT NOT NULL,
    taskId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    periodKey TEXT NOT NULL,
    completedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, taskId, userId, periodKey)
  );

  CREATE TABLE IF NOT EXISTS antinuke_autokick_exempt (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    addedBy TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS birthdays (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    day INTEGER NOT NULL,
    month INTEGER NOT NULL,
    lastAnnouncedYear INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS store_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    orderId TEXT NOT NULL,
    dateKey TEXT NOT NULL,
    seq INTEGER NOT NULL DEFAULT 0,
    storeName TEXT NOT NULL DEFAULT 'NOVA STORE',
    customerId TEXT NOT NULL,
    customerTag TEXT NOT NULL,
    sellerId TEXT NOT NULL,
    sellerTag TEXT NOT NULL,
    channelId TEXT NOT NULL,
    messageId TEXT,
    itemsJson TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    voucher INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    paymentStatus TEXT NOT NULL DEFAULT 'PAID',
    orderStatus TEXT NOT NULL DEFAULT 'COMPLETED',
    note TEXT,
    feedbackRating INTEGER,
    feedbackComment TEXT,
    feedbackAt INTEGER,
    updatedAt INTEGER,
    updatedBy TEXT,
    updatedByTag TEXT,
    createdAt INTEGER NOT NULL,
    UNIQUE (guildId, orderId)
  );
  CREATE INDEX IF NOT EXISTS idx_store_receipts_date ON store_receipts (guildId, dateKey, seq);

  CREATE TABLE IF NOT EXISTS store_order_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    receiptId INTEGER NOT NULL,
    orderId TEXT NOT NULL,
    action TEXT NOT NULL,
    actorId TEXT NOT NULL,
    actorTag TEXT NOT NULL,
    detail TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_store_order_logs_order ON store_order_logs (guildId, orderId, createdAt);

  CREATE TABLE IF NOT EXISTS store_settings (
    guildId TEXT PRIMARY KEY,
    storeName TEXT NOT NULL DEFAULT 'NOVA STORE',
    receiptChannelId TEXT,
    feedbackChannelId TEXT,
    updatedAt INTEGER NOT NULL
  );

  -- ===== Discord Commerce Store (Catalog, Tickets, Orders, Subscriptions) =====
  CREATE TABLE IF NOT EXISTS commerce_settings (
    guildId TEXT PRIMARY KEY,
    storeName TEXT NOT NULL DEFAULT 'GZW STORE',
    ticketCategoryId TEXT,
    staffRoleId TEXT,
    customerRoleId TEXT,
    salesLogChannelId TEXT,
    adminLogChannelId TEXT,
    statsChannelId TEXT,
    billingDays INTEGER NOT NULL DEFAULT 30,
    rateLimitMinutes INTEGER NOT NULL DEFAULT 10,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS commerce_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    sku TEXT NOT NULL,
    specJson TEXT NOT NULL DEFAULT '{}',
    priceVnd INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    createdAt INTEGER NOT NULL,
    UNIQUE (guildId, sku)
  );
  CREATE INDEX IF NOT EXISTS idx_commerce_products_type ON commerce_products (guildId, type, active);

  CREATE TABLE IF NOT EXISTS commerce_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    orderNo TEXT NOT NULL UNIQUE,
    userId TEXT NOT NULL,
    customerName TEXT,
    customerEmail TEXT,
    customerNote TEXT,
    productId INTEGER,
    planSnapshotJson TEXT NOT NULL DEFAULT '{}',
    amountVnd INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'DRAFT',
    paymentProvider TEXT,
    providerRef TEXT,
    serverName TEXT,
    orderNotes TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_commerce_orders_guild_status ON commerce_orders (guildId, status, createdAt);
  CREATE INDEX IF NOT EXISTS idx_commerce_orders_user ON commerce_orders (guildId, userId, createdAt);

  CREATE TABLE IF NOT EXISTS commerce_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL UNIQUE,
    orderId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_commerce_tickets_order ON commerce_tickets (guildId, orderId);

  CREATE TABLE IF NOT EXISTS commerce_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    productId INTEGER NOT NULL,
    lastOrderId INTEGER,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    currentPeriodEnd INTEGER NOT NULL,
    remindedExpiry INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_commerce_subs_user ON commerce_subscriptions (guildId, userId, status);
  CREATE INDEX IF NOT EXISTS idx_commerce_subs_expiry ON commerce_subscriptions (status, remindedExpiry, currentPeriodEnd);

  -- ===== Anti-Nuke Security (Newtype Architecture) =====
  CREATE TABLE IF NOT EXISTS antinuke_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    mode TEXT NOT NULL DEFAULT 'enforce',
    logChannelId TEXT,
    newAccountDays INTEGER NOT NULL DEFAULT 7,
    newMemberHours INTEGER NOT NULL DEFAULT 24,
    channelDeleteLimit INTEGER NOT NULL DEFAULT 5,
    channelCreateLimit INTEGER NOT NULL DEFAULT 5,
    roleDeleteLimit INTEGER NOT NULL DEFAULT 3,
    roleCreateLimit INTEGER NOT NULL DEFAULT 3,
    banLimit INTEGER NOT NULL DEFAULT 5,
    kickLimit INTEGER NOT NULL DEFAULT 5,
    webhookCreateLimit INTEGER NOT NULL DEFAULT 3,
    windowSeconds INTEGER NOT NULL DEFAULT 60,
    dmOwner INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS antinuke_whitelist (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    addedBy TEXT NOT NULL,
    note TEXT,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS antinuke_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    rule TEXT NOT NULL,
    executorId TEXT,
    targetId TEXT,
    mode TEXT NOT NULL,
    summary TEXT NOT NULL,
    actionsText TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_antinuke_logs_guild ON antinuke_logs (guildId, createdAt);

  CREATE TABLE IF NOT EXISTS antinuke_backups (
    guildId TEXT PRIMARY KEY,
    snapshotJson TEXT NOT NULL,
    createdBy TEXT,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS antinuke_lockdowns (
    guildId TEXT PRIMARY KEY,
    locked INTEGER NOT NULL DEFAULT 0,
    previousPerms TEXT,
    lockedBy TEXT,
    lockedAt INTEGER
  );

  CREATE TABLE IF NOT EXISTS honeypot_state (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    panelMessageId TEXT,
    bannedCount INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL
  );

  -- ===== Explore & Discovery (Thám hiểm, Cổ vật, Bản đồ kho báu, World Boss) =====
  CREATE TABLE IF NOT EXISTS explore_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    trips INTEGER NOT NULL DEFAULT 0,
    mapFragments INTEGER NOT NULL DEFAULT 0,
    luckCharges INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    bossDamageTotal INTEGER NOT NULL DEFAULT 0,
    lastExploreAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS explore_bag (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    relicId TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    firstFoundAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, relicId)
  );

  CREATE TABLE IF NOT EXISTS explore_codex (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    relicId TEXT NOT NULL,
    biomeId TEXT NOT NULL,
    discoveredAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, relicId)
  );

  CREATE TABLE IF NOT EXISTS explore_encounters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    biomeId TEXT NOT NULL,
    kind TEXT NOT NULL,
    payloadJson TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | RESOLVED | EXPIRED
    createdAt INTEGER NOT NULL,
    resolvedAt INTEGER
  );

  CREATE TABLE IF NOT EXISTS explore_bosses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    bossId TEXT NOT NULL,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL,
    biomeId TEXT NOT NULL,
    maxHp INTEGER NOT NULL,
    currentHp INTEGER NOT NULL,
    rewardPool INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | DEFEATED
    spawnedBy TEXT NOT NULL,
    channelId TEXT,
    messageId TEXT,
    createdAt INTEGER NOT NULL,
    defeatedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_explore_bosses_active ON explore_bosses (guildId, status);

  CREATE TABLE IF NOT EXISTS explore_boss_hits (
    bossRecordId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    damage INTEGER NOT NULL DEFAULT 0,
    hits INTEGER NOT NULL DEFAULT 0,
    lastHitAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (bossRecordId, userId)
  );

  -- ===== Fishing Minigame =====
  CREATE TABLE IF NOT EXISTS fishing_catches (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    fishId TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    unsoldCount INTEGER NOT NULL DEFAULT 0,
    maxWeight REAL NOT NULL DEFAULT 0,
    lastCaughtAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, fishId)
  );
`);

// ===== Migration: store_receipts =====
const receiptCols = db.prepare('PRAGMA table_info(store_receipts)').all().map((c) => c.name);
if (!receiptCols.includes('updatedAt')) db.exec('ALTER TABLE store_receipts ADD COLUMN updatedAt INTEGER');
if (!receiptCols.includes('updatedBy')) db.exec('ALTER TABLE store_receipts ADD COLUMN updatedBy TEXT');
if (!receiptCols.includes('updatedByTag')) db.exec('ALTER TABLE store_receipts ADD COLUMN updatedByTag TEXT');
if (!receiptCols.includes('claimedBy')) db.exec('ALTER TABLE store_receipts ADD COLUMN claimedBy TEXT');
if (!receiptCols.includes('claimedByTag')) db.exec('ALTER TABLE store_receipts ADD COLUMN claimedByTag TEXT');

// ===== Migration: werewolf upgraded columns & actions CHECK =====
const wwGameCols = db.prepare('PRAGMA table_info(werewolf_games)').all().map((c) => c.name);
if (!wwGameCols.includes('gameChannelId')) db.exec('ALTER TABLE werewolf_games ADD COLUMN gameChannelId TEXT');
if (!wwGameCols.includes('phaseEndsAt')) db.exec('ALTER TABLE werewolf_games ADD COLUMN phaseEndsAt INTEGER');
if (!wwGameCols.includes('lastEventText')) db.exec('ALTER TABLE werewolf_games ADD COLUMN lastEventText TEXT');

const wwPlayerCols = db.prepare('PRAGMA table_info(werewolf_players)').all().map((c) => c.name);
if (!wwPlayerCols.includes('witchSaveUsed')) db.exec('ALTER TABLE werewolf_players ADD COLUMN witchSaveUsed INTEGER NOT NULL DEFAULT 0');
if (!wwPlayerCols.includes('witchPoisonUsed')) db.exec('ALTER TABLE werewolf_players ADD COLUMN witchPoisonUsed INTEGER NOT NULL DEFAULT 0');
if (!wwPlayerCols.includes('hunterTargetId')) db.exec('ALTER TABLE werewolf_players ADD COLUMN hunterTargetId TEXT');

const wwActionsSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'werewolf_actions'").get()?.sql || '';
if (wwActionsSchema && !wwActionsSchema.includes("'poison'")) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE werewolf_actions_v2 (
        gameId INTEGER NOT NULL,
        round INTEGER NOT NULL,
        phase TEXT NOT NULL CHECK (phase IN ('night', 'day')),
        userId TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('kill', 'inspect', 'protect', 'vote', 'save', 'poison', 'aim', 'skip')),
        targetId TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        PRIMARY KEY (gameId, round, phase, userId)
      );
      INSERT INTO werewolf_actions_v2 (gameId, round, phase, userId, action, targetId, createdAt)
        SELECT gameId, round, phase, userId, action, targetId, createdAt FROM werewolf_actions;
      DROP TABLE werewolf_actions;
      ALTER TABLE werewolf_actions_v2 RENAME TO werewolf_actions;
    `);
  })();
}

// ===== Migration: commerce claiming & VNĐ Buyer Tiers =====
const commerceSettingsCols = db.prepare('PRAGMA table_info(commerce_settings)').all().map((c) => c.name);
if (!commerceSettingsCols.includes('stackBuyerRoles')) db.exec('ALTER TABLE commerce_settings ADD COLUMN stackBuyerRoles INTEGER NOT NULL DEFAULT 0');

const commerceOrdersCols = db.prepare('PRAGMA table_info(commerce_orders)').all().map((c) => c.name);
if (!commerceOrdersCols.includes('claimedBy')) db.exec('ALTER TABLE commerce_orders ADD COLUMN claimedBy TEXT');
if (!commerceOrdersCols.includes('claimedByTag')) db.exec('ALTER TABLE commerce_orders ADD COLUMN claimedByTag TEXT');
if (!commerceOrdersCols.includes('claimedAt')) db.exec('ALTER TABLE commerce_orders ADD COLUMN claimedAt INTEGER');

const commerceTicketsCols = db.prepare('PRAGMA table_info(commerce_tickets)').all().map((c) => c.name);
if (!commerceTicketsCols.includes('claimedBy')) db.exec('ALTER TABLE commerce_tickets ADD COLUMN claimedBy TEXT');
if (!commerceTicketsCols.includes('claimedAt')) db.exec('ALTER TABLE commerce_tickets ADD COLUMN claimedAt INTEGER');
for (const [column, type] of [
  ['formJson', 'TEXT'], ['panelMessageId', 'TEXT'], ['closedBy', 'TEXT'], ['closeReason', 'TEXT'],
  ['closedAt', 'INTEGER'], ['logged', 'INTEGER NOT NULL DEFAULT 0']
]) {
  if (!commerceTicketsCols.includes(column)) db.exec(`ALTER TABLE commerce_tickets ADD COLUMN ${column} ${type}`);
}

db.exec(`
  -- ===== Hệ thống tiền tệ VNĐ & Role Buyer theo mốc chi tiêu =====
  CREATE TABLE IF NOT EXISTS vnd_wallets (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    balanceVnd INTEGER NOT NULL DEFAULT 0 CHECK (balanceVnd >= 0),
    totalSpentVnd INTEGER NOT NULL DEFAULT 0 CHECK (totalSpentVnd >= 0),
    orderCount INTEGER NOT NULL DEFAULT 0,
    currentTierId TEXT,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE INDEX IF NOT EXISTS idx_vnd_wallets_top ON vnd_wallets (guildId, balanceVnd DESC);

  CREATE TABLE IF NOT EXISTS vnd_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    amountVnd INTEGER NOT NULL,
    balanceAfter INTEGER NOT NULL,
    source TEXT NOT NULL,
    orderId TEXT,
    serviceName TEXT,
    staffId TEXT,
    staffTag TEXT,
    note TEXT,
    refId TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_vnd_ledger_user ON vnd_ledger (guildId, userId, createdAt DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS uq_vnd_ledger_ref ON vnd_ledger (guildId, refId) WHERE refId IS NOT NULL;

  CREATE TABLE IF NOT EXISTS buyer_tier_roles (
    guildId TEXT NOT NULL,
    tierId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, tierId)
  );

  -- ===== Hệ thống Tarot 78 lá & Nhật ký xem bài =====
  CREATE TABLE IF NOT EXISTS tarot_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    spread TEXT NOT NULL,
    question TEXT,
    cardsJson TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tarot_readings_user ON tarot_readings (guildId, userId, createdAt DESC);

  CREATE TABLE IF NOT EXISTS tarot_daily (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    dayKey TEXT NOT NULL,
    cardId INTEGER NOT NULL,
    reversed INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, dayKey)
  );

  -- ===== Hệ thống Pet Nâng Cấp (Collection, Inventory, Dex) =====
  CREATE TABLE IF NOT EXISTS pet_collection (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    species TEXT NOT NULL,
    name TEXT NOT NULL,
    rarity TEXT NOT NULL DEFAULT 'common',
    shiny INTEGER NOT NULL DEFAULT 0,
    stage INTEGER NOT NULL DEFAULT 1,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    atk INTEGER NOT NULL DEFAULT 12,
    def INTEGER NOT NULL DEFAULT 10,
    spd INTEGER NOT NULL DEFAULT 10,
    bond INTEGER NOT NULL DEFAULT 10,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    isActive INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pet_collection_user ON pet_collection (guildId, userId, isActive DESC, level DESC);

  CREATE TABLE IF NOT EXISTS pet_items (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    itemId TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, itemId)
  );
`);

// ===== Migration: social_settings & confessions =====
const socialSettingsCols = db.prepare('PRAGMA table_info(social_settings)').all().map((c) => c.name);
if (!socialSettingsCols.includes('confessionReviewChannelId')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionReviewChannelId TEXT');
if (!socialSettingsCols.includes('confessionApproval')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionApproval INTEGER NOT NULL DEFAULT 0');
if (!socialSettingsCols.includes('confessionLogChannelId')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionLogChannelId TEXT');
if (!socialSettingsCols.includes('tinderMatchCategoryId')) db.exec('ALTER TABLE social_settings ADD COLUMN tinderMatchCategoryId TEXT');

const confessionCols = db.prepare('PRAGMA table_info(confessions)').all().map((c) => c.name);
if (!confessionCols.includes('status')) db.exec("ALTER TABLE confessions ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'");
if (!confessionCols.includes('imageUrl')) db.exec('ALTER TABLE confessions ADD COLUMN imageUrl TEXT');
if (!confessionCols.includes('reviewMessageId')) db.exec('ALTER TABLE confessions ADD COLUMN reviewMessageId TEXT');
if (!confessionCols.includes('reviewedBy')) db.exec('ALTER TABLE confessions ADD COLUMN reviewedBy TEXT');

// ===== Migration: pets upgraded Tamagotchi + RPG columns =====
const petCols = db.prepare('PRAGMA table_info(pets)').all().map((c) => c.name);
if (!petCols.includes('energy')) db.exec('ALTER TABLE pets ADD COLUMN energy INTEGER NOT NULL DEFAULT 100');
if (!petCols.includes('hygiene')) db.exec('ALTER TABLE pets ADD COLUMN hygiene INTEGER NOT NULL DEFAULT 100');
if (!petCols.includes('health')) db.exec('ALTER TABLE pets ADD COLUMN health INTEGER NOT NULL DEFAULT 100');
if (!petCols.includes('bond')) db.exec('ALTER TABLE pets ADD COLUMN bond INTEGER NOT NULL DEFAULT 10');
if (!petCols.includes('rarity')) db.exec("ALTER TABLE pets ADD COLUMN rarity TEXT NOT NULL DEFAULT 'common'");
if (!petCols.includes('shiny')) db.exec('ALTER TABLE pets ADD COLUMN shiny INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('stage')) db.exec('ALTER TABLE pets ADD COLUMN stage INTEGER NOT NULL DEFAULT 1');
if (!petCols.includes('atk')) db.exec('ALTER TABLE pets ADD COLUMN atk INTEGER NOT NULL DEFAULT 12');
if (!petCols.includes('def')) db.exec('ALTER TABLE pets ADD COLUMN def INTEGER NOT NULL DEFAULT 10');
if (!petCols.includes('spd')) db.exec('ALTER TABLE pets ADD COLUMN spd INTEGER NOT NULL DEFAULT 10');
if (!petCols.includes('wins')) db.exec('ALTER TABLE pets ADD COLUMN wins INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('losses')) db.exec('ALTER TABLE pets ADD COLUMN losses INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('kicks')) db.exec('ALTER TABLE pets ADD COLUMN kicks INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('lastWalkAt')) db.exec('ALTER TABLE pets ADD COLUMN lastWalkAt INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('lastTrainAt')) db.exec('ALTER TABLE pets ADD COLUMN lastTrainAt INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('lastBattleAt')) db.exec('ALTER TABLE pets ADD COLUMN lastBattleAt INTEGER NOT NULL DEFAULT 0');
if (!petCols.includes('collectionId')) db.exec('ALTER TABLE pets ADD COLUMN collectionId INTEGER');

// ===== Migration: boost_events (v10) =====
const boostCols = db.prepare('PRAGMA table_info(boost_events)').all().map((c) => c.name);
// source: 'message' (tin nhắn hệ thống Boost) | 'start' (thành viên bắt đầu Boost); linkedTo: sự kiện đã được tính từ nguồn còn lại
if (!boostCols.includes('source')) db.exec("ALTER TABLE boost_events ADD COLUMN source TEXT NOT NULL DEFAULT 'message'");
if (!boostCols.includes('linkedTo')) db.exec('ALTER TABLE boost_events ADD COLUMN linkedTo INTEGER');
db.exec("UPDATE boost_events SET status = 'PENDING' WHERE status = 'REVIEW'");

// ===== Migration: honeypot_state =====
const honeypotCols = db.prepare('PRAGMA table_info(honeypot_state)').all().map((c) => c.name);
if (!honeypotCols.includes('channelId')) db.exec("ALTER TABLE honeypot_state ADD COLUMN channelId TEXT NOT NULL DEFAULT '1579526463214846065'");
if (!honeypotCols.includes('panelMessageId')) db.exec('ALTER TABLE honeypot_state ADD COLUMN panelMessageId TEXT');
if (!honeypotCols.includes('bannedCount')) db.exec('ALTER TABLE honeypot_state ADD COLUMN bannedCount INTEGER NOT NULL DEFAULT 0');
if (!honeypotCols.includes('updatedAt')) db.exec('ALTER TABLE honeypot_state ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0');

for (const table of [
  'donation_transactions', 'donation_orders', 'donation_settings', 'payment_events', 'payment_orders', 'tickets',
  'christmas_profiles', 'christmas_advent', 'christmas_trees', 'christmas_secret_santa', 'christmas_panels',
  'christmas_bosses', 'christmas_wishes', 'christmas_wish_blessings', 'christmas_noel_claims', 'christmas_noel_announced'
]) {
  db.exec(`DROP TABLE IF EXISTS ${table}`);
}

// ===== GZW Love (khai báo sớm tại db.js để backup/restore trên boot luôn phục hồi đủ bảng) =====
db.exec(`
  CREATE TABLE IF NOT EXISTS love_marriages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userA TEXT NOT NULL,
    userB TEXT NOT NULL,
    marriedAt INTEGER NOT NULL,
    intimacy INTEGER NOT NULL DEFAULT 0,
    bio TEXT NOT NULL DEFAULT '',
    lastInteractAt INTEGER NOT NULL DEFAULT 0,
    UNIQUE(guildId, userA),
    UNIQUE(guildId, userB)
  );

  CREATE TABLE IF NOT EXISTS love_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS love_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    marriageId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    authorId TEXT NOT NULL,
    url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS love_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    marriageId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    authorId TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
`);

// ===== GZW Quest mở rộng (Ngày / Tuần / Tháng / Năm / Mốc — bền bỉ qua mọi lần restart) =====
const questProgressCols = db.prepare('PRAGMA table_info(quest_progress)').all().map((c) => c.name);
if (!questProgressCols.includes('completedAt')) db.exec('ALTER TABLE quest_progress ADD COLUMN completedAt INTEGER NOT NULL DEFAULT 0');
if (!questProgressCols.includes('updatedAt')) db.exec('ALTER TABLE quest_progress ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0');

db.exec(`
  CREATE TABLE IF NOT EXISTS quest_user_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    totalCompleted INTEGER NOT NULL DEFAULT 0,
    totalCoins INTEGER NOT NULL DEFAULT 0,
    dailyStreak INTEGER NOT NULL DEFAULT 0,
    lastCompleteDay INTEGER NOT NULL DEFAULT -1,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE INDEX IF NOT EXISTS idx_quest_progress_lookup ON quest_progress (guildId, userId, periodKey);
`);

// ===== Nâng cấp Pet RPG: Awaken, Transcend, Đội hình 3 Pet =====
const petColCols = db.prepare('PRAGMA table_info(pet_collection)').all().map((c) => c.name);
if (!petColCols.includes('awakened')) db.exec('ALTER TABLE pet_collection ADD COLUMN awakened INTEGER NOT NULL DEFAULT 0');
if (!petColCols.includes('transcended')) db.exec('ALTER TABLE pet_collection ADD COLUMN transcended INTEGER NOT NULL DEFAULT 0');
if (!petColCols.includes('teamSlot')) db.exec('ALTER TABLE pet_collection ADD COLUMN teamSlot INTEGER NOT NULL DEFAULT 0');

const byeSettingsCols = db.prepare('PRAGMA table_info(guild_settings)').all().map((c) => c.name);
if (!byeSettingsCols.includes('byeChannelId')) db.exec('ALTER TABLE guild_settings ADD COLUMN byeChannelId TEXT');
if (!byeSettingsCols.includes('byeMessage')) db.exec('ALTER TABLE guild_settings ADD COLUMN byeMessage TEXT');

// ===== THE VEIL: Kỷ Nguyên Quỷ Dị & THE LOST ARCANA & GUILD RPG =====
db.exec(`
  CREATE TABLE IF NOT EXISTS veil_characters (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    name TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT 'unknown',
    originId TEXT NOT NULL,
    pathId TEXT NOT NULL,
    realm INTEGER NOT NULL DEFAULT 1,
    realmXp INTEGER NOT NULL DEFAULT 0,
    hp INTEGER NOT NULL DEFAULT 120,
    maxHp INTEGER NOT NULL DEFAULT 120,
    sp INTEGER NOT NULL DEFAULT 60,
    maxSp INTEGER NOT NULL DEFAULT 60,
    atk INTEGER NOT NULL DEFAULT 18,
    def INTEGER NOT NULL DEFAULT 14,
    spd INTEGER NOT NULL DEFAULT 14,
    intel INTEGER NOT NULL DEFAULT 12,
    wil INTEGER NOT NULL DEFAULT 12,
    san INTEGER NOT NULL DEFAULT 100,
    cor INTEGER NOT NULL DEFAULT 0,
    ins INTEGER NOT NULL DEFAULT 10,
    luk INTEGER NOT NULL DEFAULT 10,
    stamina INTEGER NOT NULL DEFAULT 100,
    lastStaminaAt INTEGER NOT NULL DEFAULT 0,
    spiritStones INTEGER NOT NULL DEFAULT 0,
    ancientSeals INTEGER NOT NULL DEFAULT 0,
    factionId TEXT NOT NULL DEFAULT '',
    factionRank INTEGER NOT NULL DEFAULT 0,
    factionRep INTEGER NOT NULL DEFAULT 0,
    currentRegion TEXT NOT NULL DEFAULT 'pham_thanh',
    lastExploreAt INTEGER NOT NULL DEFAULT 0,
    lastTrainAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS veil_anomalies (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    anomalyId TEXT NOT NULL,
    discoveryPct INTEGER NOT NULL DEFAULT 0,
    cluesFound INTEGER NOT NULL DEFAULT 0,
    rulesVerifiedJson TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'unknown',
    sealedCount INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, anomalyId)
  );

  CREATE TABLE IF NOT EXISTS veil_knowledge (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    category TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    unlockedTopicsJson TEXT NOT NULL DEFAULT '[]',
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, category)
  );

  CREATE TABLE IF NOT EXISTS veil_artifacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    artifactId TEXT NOT NULL,
    tier INTEGER NOT NULL DEFAULT 1,
    equipped INTEGER NOT NULL DEFAULT 0,
    obtainedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS veil_memories (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    memoryId TEXT NOT NULL,
    unlockedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, memoryId)
  );

  CREATE TABLE IF NOT EXISTS veil_quests (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    questId TEXT NOT NULL,
    step INTEGER NOT NULL DEFAULT 0,
    endingId TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    choicesJson TEXT NOT NULL DEFAULT '[]',
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, questId)
  );

  CREATE TABLE IF NOT EXISTS veil_battles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    targetType TEXT NOT NULL,
    targetId TEXT NOT NULL,
    stateJson TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS arcana_cards (
    guildId TEXT NOT NULL,
    tarotId TEXT NOT NULL,
    cardIndex INTEGER NOT NULL,
    ownerId TEXT NOT NULL DEFAULT '',
    attunementStatus TEXT NOT NULL DEFAULT 'unclaimed',
    activationStatus INTEGER NOT NULL DEFAULT 0,
    lockUntil INTEGER NOT NULL DEFAULT 0,
    obtainedAt INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, tarotId)
  );

  CREATE TABLE IF NOT EXISTS arcana_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    maxSlots INTEGER NOT NULL DEFAULT 1,
    capacity INTEGER NOT NULL DEFAULT 100,
    corruption INTEGER NOT NULL DEFAULT 0,
    lastDecayAt INTEGER NOT NULL DEFAULT 0,
    protectedUntil INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS arcana_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    tarotId TEXT NOT NULL,
    fromUserId TEXT NOT NULL DEFAULT '',
    toUserId TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rpg_guilds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    tag TEXT NOT NULL,
    emblem TEXT NOT NULL DEFAULT '⚔️',
    description TEXT NOT NULL DEFAULT '',
    leaderId TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    treasuryCoins INTEGER NOT NULL DEFAULT 0,
    treasuryStones INTEGER NOT NULL DEFAULT 0,
    researchLv INTEGER NOT NULL DEFAULT 1,
    trainingLv INTEGER NOT NULL DEFAULT 1,
    reputation INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    UNIQUE(guildId, name),
    UNIQUE(guildId, tag)
  );

  CREATE TABLE IF NOT EXISTS rpg_guild_members (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    rpgGuildId INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'recruit',
    contribution INTEGER NOT NULL DEFAULT 0,
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS rpg_guild_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    rpgGuildId INTEGER NOT NULL,
    actorId TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS partner_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL DEFAULT '',
    userId TEXT NOT NULL,
    representative TEXT NOT NULL,
    serverLink TEXT NOT NULL,
    serverName TEXT NOT NULL,
    memberCount TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    staffId TEXT NOT NULL DEFAULT '',
    messageId TEXT NOT NULL DEFAULT '',
    promotedAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS loot_merges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    resultItemId INTEGER NOT NULL,
    ingredientAId INTEGER NOT NULL,
    qtyA INTEGER NOT NULL DEFAULT 1,
    ingredientBId INTEGER NOT NULL,
    qtyB INTEGER NOT NULL DEFAULT 1,
    costCoins INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    UNIQUE(guildId, resultItemId)
  );

  -- ===== GZW TempVoice (Hệ thống tạo phòng Voice tạm thời /voice) =====
  CREATE TABLE IF NOT EXISTS temp_voice_settings (
    guildId TEXT PRIMARY KEY,
    defaultRoleId TEXT,
    defaultBitrate INTEGER NOT NULL DEFAULT 64000,
    defaultUserLimit INTEGER NOT NULL DEFAULT 0,
    defaultTextEnabled INTEGER NOT NULL DEFAULT 0,
    defaultTextCategoryId TEXT,
    interfaceChannelId TEXT,
    interfaceMessageId TEXT,
    togglesJson TEXT NOT NULL DEFAULT '{}',
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS temp_voice_hubs (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    categoryId TEXT,
    mode TEXT NOT NULL DEFAULT 'default' CHECK (mode IN ('default', 'predefined', 'sequence', 'clone')),
    nameTemplate TEXT NOT NULL DEFAULT '🔊 Phòng của {user}',
    predefinedNamesJson TEXT NOT NULL DEFAULT '[]',
    cloneChannelId TEXT,
    userLimit INTEGER NOT NULL DEFAULT 0,
    bitrate INTEGER NOT NULL DEFAULT 64000,
    roleId TEXT,
    textEnabled INTEGER NOT NULL DEFAULT 0,
    textCategoryId TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tv_hubs_guild ON temp_voice_hubs (guildId);

  CREATE TABLE IF NOT EXISTS temp_voice_channels (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    hubChannelId TEXT NOT NULL,
    ownerId TEXT NOT NULL,
    textChannelId TEXT,
    seqNumber INTEGER,
    isLocked INTEGER NOT NULL DEFAULT 0,
    isHidden INTEGER NOT NULL DEFAULT 0,
    permittedJson TEXT NOT NULL DEFAULT '[]',
    rejectedJson TEXT NOT NULL DEFAULT '[]',
    notifierEnabled INTEGER NOT NULL DEFAULT 0,
    joinMessage TEXT,
    leaveMessage TEXT,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tv_channels_guild ON temp_voice_channels (guildId);

  CREATE TABLE IF NOT EXISTS temp_voice_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    roomName TEXT,
    userLimit INTEGER,
    bitrate INTEGER,
    rtcRegion TEXT,
    isLocked INTEGER NOT NULL DEFAULT 0,
    isHidden INTEGER NOT NULL DEFAULT 0,
    notifierEnabled INTEGER NOT NULL DEFAULT 0,
    joinMessage TEXT,
    leaveMessage TEXT,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW Counting (Hệ thống đếm số đầy đủ tính năng) =====
  CREATE TABLE IF NOT EXISTS counting_settings (
    guildId TEXT PRIMARY KEY,
    channelId TEXT,
    currentCount INTEGER NOT NULL DEFAULT 0,
    highScore INTEGER NOT NULL DEFAULT 0,
    highScoreAt INTEGER NOT NULL DEFAULT 0,
    totalCounts INTEGER NOT NULL DEFAULT 0,
    lastUserId TEXT,
    lastMessageId TEXT,
    guildSaves REAL NOT NULL DEFAULT 0,
    mathsEnabled INTEGER NOT NULL DEFAULT 1,
    oneByOne INTEGER NOT NULL DEFAULT 1,
    resetOnFail INTEGER NOT NULL DEFAULT 1,
    failRoleId TEXT,
    failRoleMinutes INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS counting_users (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    correctCounts INTEGER NOT NULL DEFAULT 0,
    wrongCounts INTEGER NOT NULL DEFAULT 0,
    saves REAL NOT NULL DEFAULT 0,
    lastClaimAt INTEGER NOT NULL DEFAULT 0,
    bestCount INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE INDEX IF NOT EXISTS idx_counting_users_top ON counting_users (guildId, correctCounts DESC);

  -- ===== GZW Jail (Hệ thống phạt tù / ân xá / lau dọn giảm án) =====
  CREATE TABLE IF NOT EXISTS jail_settings (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS jail_inmates (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    jailedBy TEXT NOT NULL,
    reason TEXT,
    requiredCleans INTEGER NOT NULL DEFAULT 10,
    completedCleans INTEGER NOT NULL DEFAULT 0,
    savedRolesJson TEXT NOT NULL DEFAULT '[]',
    lastCleanAt INTEGER NOT NULL DEFAULT 0,
    jailedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW ServerStats (Kênh đếm mem, bot, thông số server & mục tiêu) =====
  CREATE TABLE IF NOT EXISTS server_stats_counters (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    type TEXT NOT NULL,
    template TEXT NOT NULL,
    roleId TEXT,
    lastValue TEXT,
    lastUpdatedAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ss_counters_guild ON server_stats_counters (guildId);

  CREATE TABLE IF NOT EXISTS server_stats_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    type TEXT NOT NULL,
    target INTEGER NOT NULL,
    channelId TEXT,
    announceChannelId TEXT,
    template TEXT NOT NULL,
    reached INTEGER NOT NULL DEFAULT 0,
    reachedAt INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ss_goals_guild ON server_stats_goals (guildId);

  -- ===== GZW TTS (Hệ thống Text-to-Speech đọc tin nhắn trong kênh Voice) =====
  CREATE TABLE IF NOT EXISTS tts_settings (
    guildId TEXT PRIMARY KEY,
    channelId TEXT,
    autoJoin INTEGER NOT NULL DEFAULT 1,
    botIgnore INTEGER NOT NULL DEFAULT 1,
    requireVoice INTEGER NOT NULL DEFAULT 1,
    textInVoice INTEGER NOT NULL DEFAULT 1,
    skipEmoji INTEGER NOT NULL DEFAULT 1,
    xSaid INTEGER NOT NULL DEFAULT 0,
    serverVoice TEXT NOT NULL DEFAULT 'vi',
    speakingRate REAL NOT NULL DEFAULT 1.0,
    maxLength INTEGER NOT NULL DEFAULT 200,
    repeatedChars INTEGER NOT NULL DEFAULT 4,
    requiredPrefix TEXT NOT NULL DEFAULT '',
    requiredRoleId TEXT,
    translateEnabled INTEGER NOT NULL DEFAULT 0,
    translateLang TEXT NOT NULL DEFAULT 'vi',
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS tts_user_prefs (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    voice TEXT,
    nick TEXT,
    speakingRate REAL,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW Lootium (Redeem Codes, Custom Rarities/Items, Gacha, Lottery, Trades) =====
  CREATE TABLE IF NOT EXISTS loot_rarities (
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    chance REAL NOT NULL DEFAULT 10,
    color TEXT NOT NULL DEFAULT '#7c3aed',
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, name COLLATE NOCASE)
  );

  CREATE TABLE IF NOT EXISTS loot_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    rarity TEXT NOT NULL,
    value INTEGER NOT NULL DEFAULT 100,
    emoji TEXT NOT NULL DEFAULT '🎁',
    description TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL,
    UNIQUE (guildId, name COLLATE NOCASE)
  );

  CREATE TABLE IF NOT EXISTS loot_user_items (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    itemId INTEGER NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, itemId)
  );

  CREATE TABLE IF NOT EXISTS loot_codes (
    guildId TEXT NOT NULL,
    code TEXT NOT NULL,
    coins INTEGER NOT NULL DEFAULT 0,
    itemId INTEGER,
    maxUses INTEGER NOT NULL DEFAULT 0,
    usedCount INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, code COLLATE NOCASE)
  );

  CREATE TABLE IF NOT EXISTS loot_code_claims (
    guildId TEXT NOT NULL,
    code TEXT NOT NULL,
    userId TEXT NOT NULL,
    claimedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, code COLLATE NOCASE, userId)
  );

  CREATE TABLE IF NOT EXISTS loot_lottery (
    guildId TEXT NOT NULL,
    roundId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    tickets INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, roundId, userId)
  );

  CREATE TABLE IF NOT EXISTS loot_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    offerCoins INTEGER NOT NULL DEFAULT 0,
    requestCoins INTEGER NOT NULL DEFAULT 0,
    offerItemId INTEGER,
    offerItemQty INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    createdAt INTEGER NOT NULL
  );

  -- ===== Anti-Nuke Young Account Guard (< 7 ngày) =====
  CREATE TABLE IF NOT EXISTS antinuke_young_joins (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    lastJoinAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW Mimu System (Autoresponder, Custom Embeds, Button Responders — lưu bền vững ngoài src/) =====
  CREATE TABLE IF NOT EXISTS autoresponders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    triggerText TEXT NOT NULL,
    matchMode TEXT NOT NULL DEFAULT 'exact' CHECK (matchMode IN ('exact', 'startswith', 'includes', 'regex')),
    replyText TEXT NOT NULL DEFAULT '',
    embedName TEXT,
    buttonId INTEGER,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    UNIQUE (guildId, triggerText COLLATE NOCASE)
  );

  CREATE TABLE IF NOT EXISTS custom_embeds (
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    title TEXT,
    description TEXT,
    color TEXT DEFAULT '#7c3aed',
    authorText TEXT,
    footerText TEXT,
    imageUrl TEXT,
    thumbnailUrl TEXT,
    showTimestamp INTEGER NOT NULL DEFAULT 1,
    createdBy TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, name COLLATE NOCASE)
  );

  CREATE TABLE IF NOT EXISTS button_responders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    label TEXT NOT NULL,
    emoji TEXT,
    style TEXT NOT NULL DEFAULT 'Primary',
    replyText TEXT NOT NULL DEFAULT '',
    embedName TEXT,
    invokerOnly INTEGER NOT NULL DEFAULT 0,
    requiredRoleId TEXT,
    createdBy TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    UNIQUE (guildId, name COLLATE NOCASE)
  );

  -- ===== Server Tags (lưu bền vững ngoài src/ cùng Autoresponder) =====
  CREATE TABLE IF NOT EXISTS server_tags (
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    embedName TEXT,
    uses INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, name COLLATE NOCASE)
  );

  -- ===== Custom Role System (kiểu nemuri /customrole) =====
  CREATE TABLE IF NOT EXISTS custom_roles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== Donation Tracking & Milestone Role Rewards (kiểu nemuri /donation) =====
  CREATE TABLE IF NOT EXISTS server_donations (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    totalAmount INTEGER NOT NULL DEFAULT 0,
    donationCount INTEGER NOT NULL DEFAULT 0,
    lastDonatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS server_donation_rewards (
    guildId TEXT NOT NULL,
    threshold INTEGER NOT NULL,
    roleId TEXT NOT NULL,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, threshold)
  );

  -- ===== Nối Từ Custom Words (lưu trong SQLite để tự động backup/restore qua Discord Webhook khi xoá all file!) =====
  CREATE TABLE IF NOT EXISTS noitu_custom_words (
    phrase TEXT PRIMARY KEY COLLATE NOCASE,
    createdAt INTEGER NOT NULL
  );

  -- ===== Music Liked Tracks (kiểu Rythm /like & /liked — đồng bộ Cloud Backup) =====
  CREATE TABLE IF NOT EXISTS music_likes (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    trackId TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    author TEXT,
    durationSec INTEGER NOT NULL DEFAULT 0,
    durationText TEXT,
    thumbnail TEXT,
    likedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, trackId)
  );

  -- ===== Arcane Rank Card Settings =====
  CREATE TABLE IF NOT EXISTS rank_cards (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    accentColor TEXT DEFAULT '#A78BFA',
    bannerUrl TEXT,
    bio TEXT,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== Koya Personal Checklist =====
  CREATE TABLE IF NOT EXISTS user_checklists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    content TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_user_checklists ON user_checklists (guildId, userId, sortOrder, id);

  -- ===== Koya Command Mute (theo kênh hoặc toàn server) =====
  CREATE TABLE IF NOT EXISTS muted_commands (
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    commandName TEXT NOT NULL,
    mutedBy TEXT NOT NULL,
    mutedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, channelId, commandName)
  );

  -- ===== Koya Dynamic AutoRole =====
  CREATE TABLE IF NOT EXISTS guild_autoroles (
    guildId TEXT NOT NULL,
    roleId TEXT NOT NULL,
    targetType TEXT NOT NULL DEFAULT 'member',
    delaySeconds INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, roleId)
  );

  -- ===== Koya Casino Jackpot & Stats =====
  CREATE TABLE IF NOT EXISTS casino_jackpots (
    guildId TEXT PRIMARY KEY,
    pool INTEGER NOT NULL DEFAULT 5000,
    lastWinnerId TEXT,
    lastWonAmount INTEGER NOT NULL DEFAULT 0,
    lastWonAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS casino_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    bets INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    totalWagered INTEGER NOT NULL DEFAULT 0,
    totalWon INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  -- ===== GZW Horse Race Pro & Games Expansion Stats =====
  CREATE TABLE IF NOT EXISTS horse_race_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    races INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    totalBet INTEGER NOT NULL DEFAULT 0,
    totalWon INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS game_expansion_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    gameKey TEXT NOT NULL,
    played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    bestStreak INTEGER NOT NULL DEFAULT 0,
    currentStreak INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, gameKey)
  );
`);

const noituChCols = db.prepare('PRAGMA table_info(noitu_channels)').all().map((c) => c.name);
if (!noituChCols.includes('difficulty')) db.exec("ALTER TABLE noitu_channels ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'normal'");
if (!noituChCols.includes('roundCount')) db.exec('ALTER TABLE noitu_channels ADD COLUMN roundCount INTEGER NOT NULL DEFAULT 0');

const noituStatCols = db.prepare('PRAGMA table_info(noitu_stats)').all().map((c) => c.name);
if (!noituStatCols.includes('wins')) db.exec('ALTER TABLE noitu_stats ADD COLUMN wins INTEGER NOT NULL DEFAULT 0');

const tvChannelCols = db.prepare('PRAGMA table_info(temp_voice_channels)').all().map((c) => c.name);
if (!tvChannelCols.includes('notifierEnabled')) db.exec('ALTER TABLE temp_voice_channels ADD COLUMN notifierEnabled INTEGER NOT NULL DEFAULT 0');
if (!tvChannelCols.includes('joinMessage')) db.exec('ALTER TABLE temp_voice_channels ADD COLUMN joinMessage TEXT');
if (!tvChannelCols.includes('leaveMessage')) db.exec('ALTER TABLE temp_voice_channels ADD COLUMN leaveMessage TEXT');

// ===== Statbot Analytics, Confessions Pro, Party Games & Global Chat =====
const socialCols = db.prepare('PRAGMA table_info(social_settings)').all().map((c) => c.name);
if (!socialCols.includes('confessionMenuTitle')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionMenuTitle TEXT');
if (!socialCols.includes('confessionPostTitle')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionPostTitle TEXT');
if (!socialCols.includes('confessionColor')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionColor TEXT');
if (!socialCols.includes('confessionLogChannelId')) db.exec('ALTER TABLE social_settings ADD COLUMN confessionLogChannelId TEXT');

db.exec(`
  CREATE TABLE IF NOT EXISTS statbot_channel_daily (
    guildId TEXT NOT NULL,
    channelId TEXT NOT NULL,
    dayKey TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0,
    voiceMinutes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, channelId, dayKey)
  );

  CREATE TABLE IF NOT EXISTS statbot_user_daily (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    dayKey TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0,
    voiceMinutes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, dayKey)
  );

  CREATE TABLE IF NOT EXISTS statbot_emoji_usage (
    guildId TEXT NOT NULL,
    emojiKey TEXT NOT NULL,
    emojiDisplay TEXT NOT NULL,
    usedCount INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, emojiKey)
  );

  CREATE TABLE IF NOT EXISTS statbot_invites (
    guildId TEXT NOT NULL,
    inviterId TEXT NOT NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    leaves INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, inviterId)
  );

  CREATE TABLE IF NOT EXISTS statbot_privacy (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    isPrivate INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS statbot_filters (
    guildId TEXT NOT NULL,
    kind TEXT NOT NULL,
    targetId TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'blacklist',
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, kind, targetId)
  );

  CREATE TABLE IF NOT EXISTS confession_bans (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    bannedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS confession_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    confessionNo INTEGER NOT NULL,
    reporterId TEXT NOT NULL,
    reason TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS confession_anon_dms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    senderId TEXT NOT NULL,
    targetId TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS party_game_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    game TEXT NOT NULL,
    wins INTEGER NOT NULL DEFAULT 0,
    played INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, game)
  );

  CREATE TABLE IF NOT EXISTS global_chat_channels (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    guildName TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    requestedBy TEXT NOT NULL,
    approvedBy TEXT NOT NULL DEFAULT '',
    reviewChannelId TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS global_chat_bans (
    guildId TEXT PRIMARY KEY,
    reason TEXT NOT NULL DEFAULT '',
    bannedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  -- ===== GZW Island Adventure RPG & Minigames Hub =====
  CREATE TABLE IF NOT EXISTS adventure_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    captainName TEXT NOT NULL DEFAULT 'Thuyền Trưởng GZW',
    islandIndex INTEGER NOT NULL DEFAULT 0,
    maxIslandIndex INTEGER NOT NULL DEFAULT 0,
    shipLevel INTEGER NOT NULL DEFAULT 1,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    hp INTEGER NOT NULL DEFAULT 100,
    maxHp INTEGER NOT NULL DEFAULT 100,
    energy INTEGER NOT NULL DEFAULT 10,
    maxEnergy INTEGER NOT NULL DEFAULT 10,
    lastEnergyAt INTEGER NOT NULL DEFAULT 0,
    gold INTEGER NOT NULL DEFAULT 250,
    treasuresFound INTEGER NOT NULL DEFAULT 0,
    bossesDefeated INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'vi',
    notifyDm INTEGER NOT NULL DEFAULT 1,
    notifyEvents INTEGER NOT NULL DEFAULT 1,
    reminderEnabled INTEGER NOT NULL DEFAULT 0,
    reminderMinutes INTEGER NOT NULL DEFAULT 60,
    lastReminderAt INTEGER NOT NULL DEFAULT 0,
    relicsJson TEXT NOT NULL DEFAULT '[]',
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );
  CREATE INDEX IF NOT EXISTS idx_adventure_top ON adventure_profiles (guildId, level DESC, xp DESC);

  CREATE TABLE IF NOT EXISTS minigame_hub_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    gameKey TEXT NOT NULL,
    played INTEGER NOT NULL DEFAULT 0,
    won INTEGER NOT NULL DEFAULT 0,
    bestScore INTEGER NOT NULL DEFAULT 0,
    totalCoins INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, gameKey)
  );
  CREATE INDEX IF NOT EXISTS idx_minigame_hub_top ON minigame_hub_stats (guildId, gameKey, won DESC, bestScore DESC);

  -- ===== Roleplay Actions, Emoji Target, Guess Number, NoiTu Blacklist, Ticket Pro, Timezone =====
  CREATE TABLE IF NOT EXISTS roleplay_stats (
    guildId TEXT NOT NULL,
    senderId TEXT NOT NULL,
    targetId TEXT NOT NULL,
    action TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, senderId, targetId, action)
  );

  CREATE TABLE IF NOT EXISTS emoji_targets (
    userId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    guildName TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS guess_number_channels (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    minNum INTEGER NOT NULL DEFAULT 1,
    maxNum INTEGER NOT NULL DEFAULT 100,
    secretNumber INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    roundNo INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS noitu_blacklist (
    guildId TEXT NOT NULL,
    word TEXT NOT NULL,
    addedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, word)
  );

  CREATE TABLE IF NOT EXISTS ticket_pro_config (
    guildId TEXT PRIMARY KEY,
    autoCloseHours INTEGER NOT NULL DEFAULT 0,
    supportRoleIdsJson TEXT NOT NULL DEFAULT '[]',
    adminRoleIdsJson TEXT NOT NULL DEFAULT '[]',
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ticket_blacklist (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    addedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS ticket_oncall (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS ticket_tags (
    guildId TEXT NOT NULL,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    createdBy TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, name)
  );

  CREATE TABLE IF NOT EXISTS ticket_kb (
    guildId TEXT NOT NULL,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    createdBy TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, slug)
  );

  CREATE TABLE IF NOT EXISTS ticket_autoclose_exclude (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    excludedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_timezones (
    userId TEXT PRIMARY KEY,
    tz TEXT NOT NULL,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS timezone_channels (
    channelId TEXT PRIMARY KEY,
    guildId TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS voice_247_anchors (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    startedAt INTEGER NOT NULL,
    totalMs INTEGER NOT NULL DEFAULT 0,
    lastConnectedAt INTEGER NOT NULL DEFAULT 0,
    reconnectCount INTEGER NOT NULL DEFAULT 0,
    setBy TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL
  );
`);

db.filePath = DB_FILE;
module.exports = db;
