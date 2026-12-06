// تعريف قاعدة البيانات (SQLite / libSQL — متوافق مع Turso). الهجرة idempotent.
export const SCHEMA_VERSION = 'v3.0-libsql';

export const CENTERS_SEED = [
  ['الحملة الميكانيكية بديوان عام المحافظة', 100, 150, 1],
  ['الوحدة المركزية للمعدات الثقيلة', 151, 200, 2],
  ['مركز الخارجة', 251, 450, 3],
  ['مركز الداخلة', 451, 800, 4],
  ['مركز الفرافرة', 801, 1000, 5],
  ['مركز بلاط', 1001, 1150, 6],
  ['مركز باريس', 1151, 1300, 7],
];
export const MAINT_TYPES_SEED = ['دورية', 'توكيل', 'عطل'];
export const RECEIVED_FROM = ['مخزن', 'مورد', 'سلفة', 'توكيل'];
export const PERMISSIONS = ['records.create', 'records.edit', 'records.delete', 'records.export'];
export const DEFAULT_CENTER_USER_PERMS = ['records.create', 'records.edit'];

export const NOW_SQL = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
const TS = `TEXT NOT NULL DEFAULT (${NOW_SQL})`;

// لا نعتمد على تفعيل FOREIGN KEYS في الاتصال (Turso/HTTP): العزل بين المراكز مضمون أيضًا بـ triggers أدناه.
export const DDL = `
CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  code_from INTEGER NOT NULL,
  code_to INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at ${TS},
  CHECK (code_from <= code_to)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','center_user')),
  center_id INTEGER REFERENCES centers(id),
  active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  created_at ${TS},
  is_demo INTEGER NOT NULL DEFAULT 0,
  CHECK ((role = 'super_admin' AND center_id IS NULL) OR (role = 'center_user' AND center_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_users_center ON users (center_id);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (user_id, permission)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  family TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  created_at ${TS}
);
CREATE INDEX IF NOT EXISTS idx_rt_family ON refresh_tokens (family);
CREATE INDEX IF NOT EXISTS idx_rt_user ON refresh_tokens (user_id);

CREATE TABLE IF NOT EXISTS login_throttle (
  key TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at ${TS}
);

CREATE TABLE IF NOT EXISTS vehicle_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES centers(id),
  code INTEGER NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at ${TS},
  UNIQUE (id, center_id)
);
CREATE INDEX IF NOT EXISTS idx_codes_center ON vehicle_codes (center_id, code);

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id INTEGER NOT NULL REFERENCES centers(id),
  number TEXT NOT NULL,
  number_norm TEXT NOT NULL,
  code_id INTEGER NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id),
  created_at ${TS},
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (code_id, center_id) REFERENCES vehicle_codes (id, center_id),
  UNIQUE (id, center_id),
  UNIQUE (center_id, number_norm)
);

CREATE TABLE IF NOT EXISTS maintenance_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS spare_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  uses INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS maintenance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT UNIQUE,
  vehicle_id INTEGER NOT NULL,
  center_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  breakdown_id INTEGER,
  breakdown_date TEXT NOT NULL,
  breakdown_type TEXT NOT NULL,
  notes TEXT,
  maintenance_date TEXT NOT NULL,
  maintenance_type_id INTEGER NOT NULL REFERENCES maintenance_types(id),
  tires_qty INTEGER NOT NULL DEFAULT 0 CHECK (tires_qty >= 0),
  batteries_qty INTEGER NOT NULL DEFAULT 0 CHECK (batteries_qty >= 0),
  spare_parts TEXT,
  received_from TEXT CHECK (received_from IN ('مخزن','مورد','سلفة','توكيل')),
  filters_qty INTEGER NOT NULL DEFAULT 0 CHECK (filters_qty >= 0),
  oil_qty REAL NOT NULL DEFAULT 0 CHECK (oil_qty >= 0),
  odometer REAL CHECK (odometer >= 0),
  officer TEXT,
  driver TEXT,
  tire_size TEXT,
  created_at ${TS},
  updated_at TEXT,
  updated_by INTEGER REFERENCES users(id),
  deleted_at TEXT,
  deleted_by INTEGER REFERENCES users(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (vehicle_id, center_id) REFERENCES vehicles (id, center_id)
);
CREATE INDEX IF NOT EXISTS idx_rec_center_date ON maintenance_records (center_id, maintenance_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_date ON maintenance_records (maintenance_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_vehicle ON maintenance_records (vehicle_id, maintenance_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_breakdown ON maintenance_records (breakdown_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_center_breakdown ON maintenance_records (center_id, breakdown_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_type_date ON maintenance_records (maintenance_type_id, maintenance_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_cov ON maintenance_records (center_id, maintenance_type_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_user ON maintenance_records (user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_deleted ON maintenance_records (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  uploaded_by INTEGER,
  created_at ${TS}
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at ${TS},
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  center_id INTEGER,
  old_data TEXT,
  new_data TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs (at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity, entity_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs (user_id, id DESC);

CREATE TRIGGER IF NOT EXISTS trg_audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_veh_center BEFORE INSERT ON vehicles
  WHEN NOT EXISTS (SELECT 1 FROM vehicle_codes WHERE id = NEW.code_id AND center_id = NEW.center_id)
  BEGIN SELECT RAISE(ABORT, 'code does not belong to vehicle center'); END;
CREATE TRIGGER IF NOT EXISTS trg_rec_center BEFORE INSERT ON maintenance_records
  WHEN NOT EXISTS (SELECT 1 FROM vehicles WHERE id = NEW.vehicle_id AND center_id = NEW.center_id)
  BEGIN SELECT RAISE(ABORT, 'vehicle does not belong to record center'); END;
CREATE TRIGGER IF NOT EXISTS trg_code_move BEFORE UPDATE OF center_id ON vehicle_codes
  WHEN EXISTS (SELECT 1 FROM vehicles WHERE code_id = OLD.id)
  BEGIN SELECT RAISE(ABORT, 'cannot move a code linked to a vehicle'); END;
`;

// الأعطال: كل عطل = (سيارة + كود + تاريخ + نوع) وتحته جدول عمليات الصيانة (يُنفَّذ بعد التأكد من عمود breakdown_id)
export const DDL_BREAKDOWNS = `
CREATE TABLE IF NOT EXISTS breakdowns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL,
  center_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  breakdown_date TEXT NOT NULL,
  breakdown_type TEXT NOT NULL,
  notes TEXT,
  created_at ${TS},
  updated_at TEXT,
  updated_by INTEGER REFERENCES users(id),
  deleted_at TEXT,
  deleted_by INTEGER REFERENCES users(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (vehicle_id, center_id) REFERENCES vehicles (id, center_id)
);
CREATE INDEX IF NOT EXISTS idx_bd_center_date ON breakdowns (center_id, breakdown_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bd_date ON breakdowns (breakdown_date DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bd_vehicle ON breakdowns (vehicle_id, breakdown_date DESC);
CREATE INDEX IF NOT EXISTS idx_rec_bd ON maintenance_records (breakdown_id, maintenance_date, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rec_veh_export ON maintenance_records (vehicle_id, maintenance_date, id) WHERE deleted_at IS NULL;
CREATE TRIGGER IF NOT EXISTS trg_bd_center BEFORE INSERT ON breakdowns
  WHEN NOT EXISTS (SELECT 1 FROM vehicles WHERE id = NEW.vehicle_id AND center_id = NEW.center_id)
  BEGIN SELECT RAISE(ABORT, 'vehicle does not belong to breakdown center'); END;
CREATE TRIGGER IF NOT EXISTS trg_rec_bd_ins BEFORE INSERT ON maintenance_records
  WHEN NEW.breakdown_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM breakdowns WHERE id = NEW.breakdown_id AND center_id = NEW.center_id AND vehicle_id = NEW.vehicle_id)
  BEGIN SELECT RAISE(ABORT, 'breakdown does not belong to record vehicle/center'); END;
`;
