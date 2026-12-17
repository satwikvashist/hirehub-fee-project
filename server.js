import cors from 'cors';
import express from 'express';
import mysql from 'mysql2/promise';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const db = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hirehub_db'
});

function formatRow(row) {
    return {
        id: String(row.app_id),
        name: row.full_name,
        email: row.email,
        role: row.role_title,
        experience: row.experience_years,
        portfolio: row.portfolio_url,
        pitch: row.pitch || '',
        status: row.status
    };
}

// Health check
app.get('/api/health', async (_req, res) => {
    try {
        await db.query('SELECT 1');
        res.json({ ok: true, database: 'hirehub_db' });
    } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

// Read all applications via SQL View (vw_applications)
app.get('/api/applications', async (_req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM vw_applications ORDER BY app_id DESC');
        res.json(rows.map(formatRow));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Submit application (Transaction: upsert candidate + insert application)
app.post('/api/applications', async (req, res) => {
    const { name, email, role, experience, portfolio, pitch = '' } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [roleRows] = await conn.query('SELECT role_id FROM roles WHERE title = ? LIMIT 1', [role]);
        if (!roleRows.length) {
            await conn.rollback();
            return res.status(400).json({ error: 'Selected role not found in database.' });
        }
        const roleId = roleRows[0].role_id;

        const [candRows] = await conn.query('SELECT candidate_id FROM candidates WHERE email = ? LIMIT 1', [cleanEmail]);
        let candidateId;

        if (candRows.length) {
            candidateId = candRows[0].candidate_id;
            await conn.query(
                'UPDATE candidates SET full_name = ?, portfolio_url = ?, experience_years = ? WHERE candidate_id = ?',
                [name.trim(), portfolio.trim(), Number(experience), candidateId]
            );
        } else {
            const [ins] = await conn.query(
                'INSERT INTO candidates (full_name, email, portfolio_url, experience_years) VALUES (?, ?, ?, ?)',
                [name.trim(), cleanEmail, portfolio.trim(), Number(experience)]
            );
            candidateId = ins.insertId;
        }

        const [appIns] = await conn.query(
            'INSERT INTO applications (candidate_id, role_id, pitch, status) VALUES (?, ?, ?, ?)',
            [candidateId, roleId, pitch.trim(), 'Applied']
        );

        await conn.commit();
        res.status(201).json({
            id: String(appIns.insertId),
            name: name.trim(),
            email: cleanEmail,
            role,
            experience: Number(experience),
            portfolio: portfolio.trim(),
            pitch: pitch.trim(),
            status: 'Applied'
        });
    } catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'You have already applied for this role.' });
        }
        res.status(500).json({ error: err.message });
    } finally {
        conn.release();
    }
});

// Toggle status (calls Stored Procedure sp_shortlist -> fires Trigger trg_status_log)
app.patch('/api/applications/:id', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT status FROM applications WHERE app_id = ? LIMIT 1', [req.params.id]);
        if (!rows.length) return res.status(404).json({ error: 'Application not found.' });

        const nextStatus = rows[0].status === 'Shortlisted' ? 'Applied' : 'Shortlisted';
        if (nextStatus === 'Shortlisted') {
            await db.query('CALL sp_shortlist(?)', [req.params.id]);
        } else {
            await db.query("UPDATE applications SET status = 'Applied' WHERE app_id = ?", [req.params.id]);
        }
        res.json({ id: String(req.params.id), status: nextStatus });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Delete application
app.delete('/api/applications/:id', async (req, res) => {
    try {
        await db.query('DELETE FROM applications WHERE app_id = ?', [req.params.id]);
        res.json({ deleted: true, id: String(req.params.id) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`HireHub MySQL API running on http://localhost:${PORT}`);
});
