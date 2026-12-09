const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json());

const dbConfig = {
  host: process.env.DB_HOST || 'db',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'rootpass',
  database: process.env.DB_NAME || 'hosteldb',
  waitForConnections: true,
  connectionLimit: 10
};

let pool;

// ---------- Database setup (retry + tables + sample data) ----------
async function initDB() {
  for (let i = 1; i <= 30; i++) {
    try {
      pool = mysql.createPool(dbConfig);
      await pool.query(`CREATE TABLE IF NOT EXISTS rooms (
        id INT AUTO_INCREMENT PRIMARY KEY,
        room_no VARCHAR(20) NOT NULL UNIQUE,
        room_type VARCHAR(30) NOT NULL,
        floor INT NOT NULL DEFAULT 1,
        capacity INT NOT NULL,
        fee INT NOT NULL
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS students (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        roll_no VARCHAR(50) NOT NULL,
        phone VARCHAR(30) NOT NULL,
        department VARCHAR(80) NOT NULL,
        room_id INT NULL,
        fee_paid TINYINT(1) NOT NULL DEFAULT 0,
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL
      )`);
      await seedData();
      console.log('Database connected, tables ready.');
      return;
    } catch (err) {
      console.log(`DB not ready (try ${i}/30): ${err.code || err.message}`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.error('Database se connect nahi ho saka.');
  process.exit(1);
}

// Pehli dafa demo ke liye sample data
async function seedData() {
  const [[{ c }]] = await pool.query('SELECT COUNT(*) AS c FROM rooms');
  if (c > 0) return;
  await pool.query(`INSERT INTO rooms (room_no, room_type, floor, capacity, fee) VALUES
    ('101','Single',1,1,12000),
    ('102','Double',1,2,9000),
    ('103','Double',1,2,9000),
    ('201','Triple',2,3,7000),
    ('202','Triple',2,3,7000),
    ('301','Single',3,1,13000)`);
  await pool.query(`INSERT INTO students (name, roll_no, phone, department, room_id, fee_paid) VALUES
    ('Ayesha Khan','CS-21-014','0300-1234567','Computer Science',(SELECT id FROM rooms WHERE room_no='101'),1),
    ('Fatima Ali','SE-21-032','0311-7654321','Software Engineering',(SELECT id FROM rooms WHERE room_no='102'),1),
    ('Hira Noor','BBA-22-007','0333-1112233','Business Admin',(SELECT id FROM rooms WHERE room_no='102'),0),
    ('Sana Malik','EE-22-021','0345-9988776','Electrical Eng',(SELECT id FROM rooms WHERE room_no='201'),0),
    ('Zainab Raza','CS-22-045','0322-4455667','Computer Science',NULL,0)`);
  console.log('Sample data inserted.');
}

const wrap = fn => (req, res) => fn(req, res).catch(e => {
  console.error(e);
  res.status(500).json({ error: e.message });
});

// ---------- Routes ----------
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/stats', wrap(async (req, res) => {
  const [[r]] = await pool.query('SELECT COUNT(*) AS rooms, COALESCE(SUM(capacity),0) AS beds FROM rooms');
  const [[s]] = await pool.query(`SELECT COUNT(*) AS students,
      COALESCE(SUM(room_id IS NOT NULL),0) AS allocated,
      COALESCE(SUM(fee_paid = 0),0) AS fee_pending FROM students`);
  const beds = Number(r.beds), allocated = Number(s.allocated);
  res.json({
    total_rooms: Number(r.rooms),
    total_beds: beds,
    occupied_beds: allocated,
    available_beds: beds - allocated,
    total_students: Number(s.students),
    fee_pending: Number(s.fee_pending)
  });
}));

// Rooms
app.get('/api/rooms', wrap(async (req, res) => {
  const [rows] = await pool.query(`
    SELECT r.*, COUNT(s.id) AS occupied
    FROM rooms r LEFT JOIN students s ON s.room_id = r.id
    GROUP BY r.id ORDER BY r.room_no`);
  res.json(rows);
}));

app.post('/api/rooms', wrap(async (req, res) => {
  const { room_no, room_type, floor, capacity, fee } = req.body;
  if (!room_no || !room_type || !capacity || !fee) {
    return res.status(400).json({ error: 'Sab fields zaroori hain' });
  }
  try {
    await pool.query(
      'INSERT INTO rooms (room_no, room_type, floor, capacity, fee) VALUES (?,?,?,?,?)',
      [room_no, room_type, floor || 1, capacity, fee]);
    res.status(201).json({ message: 'Room add ho gaya' });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Yeh room number pehle se maujood hai' });
    throw e;
  }
}));

app.delete('/api/rooms/:id', wrap(async (req, res) => {
  await pool.query('DELETE FROM rooms WHERE id = ?', [req.params.id]);
  res.json({ message: 'Room delete ho gaya' });
}));

// Students
app.get('/api/students', wrap(async (req, res) => {
  const [rows] = await pool.query(`
    SELECT s.*, r.room_no FROM students s
    LEFT JOIN rooms r ON r.id = s.room_id ORDER BY s.id DESC`);
  res.json(rows);
}));

app.post('/api/students', wrap(async (req, res) => {
  const { name, roll_no, phone, department } = req.body;
  if (!name || !roll_no || !phone || !department) {
    return res.status(400).json({ error: 'Sab fields zaroori hain' });
  }
  await pool.query(
    'INSERT INTO students (name, roll_no, phone, department) VALUES (?,?,?,?)',
    [name, roll_no, phone, department]);
  res.status(201).json({ message: 'Student add ho gaya' });
}));

app.delete('/api/students/:id', wrap(async (req, res) => {
  await pool.query('DELETE FROM students WHERE id = ?', [req.params.id]);
  res.json({ message: 'Student delete ho gaya' });
}));

// Room allot karna (capacity check ke saath)
app.post('/api/students/:id/allocate', wrap(async (req, res) => {
  const { room_id } = req.body;
  const [[room]] = await pool.query(`
    SELECT r.capacity, COUNT(s.id) AS occupied
    FROM rooms r LEFT JOIN students s ON s.room_id = r.id
    WHERE r.id = ? GROUP BY r.id`, [room_id]);
  if (!room) return res.status(404).json({ error: 'Room nahi mila' });
  if (Number(room.occupied) >= room.capacity) {
    return res.status(400).json({ error: 'Yeh room full hai' });
  }
  await pool.query('UPDATE students SET room_id = ? WHERE id = ?', [room_id, req.params.id]);
  res.json({ message: 'Room allot ho gaya' });
}));

app.post('/api/students/:id/vacate', wrap(async (req, res) => {
  await pool.query('UPDATE students SET room_id = NULL WHERE id = ?', [req.params.id]);
  res.json({ message: 'Room khali kar diya' });
}));

app.post('/api/students/:id/toggle-fee', wrap(async (req, res) => {
  await pool.query('UPDATE students SET fee_paid = NOT fee_paid WHERE id = ?', [req.params.id]);
  res.json({ message: 'Fee status update ho gaya' });
}));

initDB().then(() => {
  app.listen(5000, () => console.log('Hostel backend running on port 5000'));
});
