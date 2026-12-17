-- ============================================================
-- HireHub Database (Ultra-Simple MySQL 8.0 Script)
-- ============================================================

DROP DATABASE IF EXISTS hirehub_db;
CREATE DATABASE hirehub_db;
USE hirehub_db;

-- 1. TABLES (4 Simple Tables in 3NF)
CREATE TABLE roles (
    role_id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(100) NOT NULL UNIQUE,
    department VARCHAR(50) NOT NULL,
    salary_range VARCHAR(40) NOT NULL
);

CREATE TABLE candidates (
    candidate_id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    portfolio_url VARCHAR(255) NOT NULL,
    experience_years INT NOT NULL CHECK (experience_years BETWEEN 0 AND 30)
);

CREATE TABLE applications (
    app_id INT AUTO_INCREMENT PRIMARY KEY,
    candidate_id INT NOT NULL,
    role_id INT NOT NULL,
    pitch VARCHAR(500) DEFAULT '',
    status ENUM('Applied', 'Shortlisted') NOT NULL DEFAULT 'Applied',
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (candidate_id, role_id),
    FOREIGN KEY (candidate_id) REFERENCES candidates(candidate_id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE RESTRICT
);

CREATE TABLE audit_log (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    app_id INT NOT NULL,
    message VARCHAR(150) NOT NULL,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. INDEX & VIEW
CREATE INDEX idx_app_status ON applications(status);

CREATE VIEW vw_applications AS
SELECT
    a.app_id,
    c.full_name,
    c.email,
    c.portfolio_url,
    c.experience_years,
    r.title AS role_title,
    a.pitch,
    a.status,
    a.applied_at
FROM applications a
JOIN candidates c ON a.candidate_id = c.candidate_id
JOIN roles r ON a.role_id = r.role_id;

-- 3. SEED DATA
INSERT INTO roles (title, department, salary_range) VALUES
('Full Stack Engineer', 'Engineering', '$95k - $130k'),
('Product & UI/UX Designer', 'Design', '$85k - $115k'),
('LLM / ML Systems Engineer', 'AI Systems', '$120k - $160k');

INSERT INTO candidates (full_name, email, portfolio_url, experience_years) VALUES
('Elena Rostova', 'elena@domain.io', 'https://github.com/elena', 4),
('Marcus Vance', 'marcus@vance.dev', 'https://github.com/marcus', 6),
('Aarav Sharma', 'aarav@mlstudio.ai', 'https://github.com/aarav', 1);

INSERT INTO applications (candidate_id, role_id, pitch, status) VALUES
(1, 1, 'Built React dashboards and REST APIs.', 'Shortlisted'),
(2, 2, 'Created Figma design systems.', 'Shortlisted'),
(3, 3, 'Trained PyTorch RAG models.', 'Applied'),
(1, 3, 'Interested in AI engineering.', 'Applied');

-- 4. FUNCTION, TRIGGER, PROCEDURE & CURSOR
DELIMITER //

CREATE FUNCTION fn_level(years INT)
RETURNS VARCHAR(15)
DETERMINISTIC
BEGIN
    IF years < 2 THEN RETURN 'Junior';
    ELSEIF years <= 5 THEN RETURN 'Mid-Level';
    ELSE RETURN 'Senior';
    END IF;
END //

CREATE TRIGGER trg_status_log
AFTER UPDATE ON applications
FOR EACH ROW
BEGIN
    IF OLD.status <> NEW.status THEN
        INSERT INTO audit_log (app_id, message)
        VALUES (NEW.app_id, CONCAT('Status changed to ', NEW.status));
    END IF;
END //

CREATE PROCEDURE sp_shortlist(IN p_app_id INT)
BEGIN
    UPDATE applications SET status = 'Shortlisted' WHERE app_id = p_app_id;
END //

CREATE PROCEDURE sp_role_count()
BEGIN
    DECLARE done INT DEFAULT 0;
    DECLARE v_id INT;
    DECLARE v_title VARCHAR(100);
    DECLARE v_count INT;
    DECLARE v_summary VARCHAR(500) DEFAULT '';

    DECLARE cur CURSOR FOR SELECT role_id, title FROM roles;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;

    OPEN cur;
    read_loop: LOOP
        FETCH cur INTO v_id, v_title;
        IF done = 1 THEN LEAVE read_loop; END IF;
        SELECT COUNT(*) INTO v_count FROM applications WHERE role_id = v_id;
        SET v_summary = CONCAT(v_summary, IF(v_summary = '', '', ' | '), v_title, ': ', v_count);
    END LOOP;
    CLOSE cur;

    SELECT v_summary AS role_counts;
END //

DELIMITER ;

-- 5. 5 SIMPLE USE CASES

-- UC1: Candidate Login View (only Elena's applications)
SELECT a.app_id, r.title, a.status
FROM applications a
JOIN candidates c ON a.candidate_id = c.candidate_id
JOIN roles r ON a.role_id = r.role_id
WHERE c.email = 'elena@domain.io';

-- UC2: Admin View (JOIN + Function)
SELECT c.full_name, r.title, fn_level(c.experience_years) AS level, a.status
FROM applications a
JOIN candidates c ON a.candidate_id = c.candidate_id
JOIN roles r ON a.role_id = r.role_id;

-- UC3: Applications per Department (GROUP BY + View)
SELECT r.department, COUNT(a.app_id) AS total_apps
FROM roles r
LEFT JOIN applications a ON r.role_id = a.role_id
GROUP BY r.department
HAVING COUNT(a.app_id) >= 1;
SELECT * FROM vw_applications;

-- UC4: Subquery + Shortlist Procedure + Trigger Audit Log
SELECT full_name, experience_years
FROM candidates
WHERE experience_years > (SELECT AVG(experience_years) FROM candidates);
CALL sp_shortlist(3);
SELECT * FROM audit_log;

-- UC5: Cursor Procedure + Transaction Rollback
CALL sp_role_count();
START TRANSACTION;
DELETE FROM applications WHERE app_id = 4;
ROLLBACK;
SELECT COUNT(*) AS remaining_apps FROM applications;
