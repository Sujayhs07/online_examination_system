import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone

from auth import hash_password
from config import DATABASE_DIR, DB_LOCK, DB_PATH, SCHEMA_PATH


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_iso(dt: datetime | None = None) -> str:
    return (dt or utc_now()).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_connection() -> sqlite3.Connection:
    os.makedirs(DATABASE_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    cols = [r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_db() -> None:
    with DB_LOCK:
        conn = get_connection()
        try:
            with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
                conn.executescript(f.read())

            # Upgrade legacy users CHECK constraint if 'ADMIN' isn't allowed yet
            users_sql_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").fetchone()
            if users_sql_row and "'ADMIN'" not in (users_sql_row["sql"] or ""):
                conn.executescript(
                    """
                    PRAGMA foreign_keys = OFF;
                    CREATE TABLE users_new (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        email TEXT UNIQUE NOT NULL,
                        password_hash TEXT NOT NULL DEFAULT '',
                        role TEXT NOT NULL CHECK(role IN ('STUDENT', 'TEACHER', 'ADMIN')),
                        subtitle TEXT NOT NULL,
                        department TEXT NOT NULL
                    );
                    INSERT INTO users_new (id, name, email, password_hash, role, subtitle, department)
                    SELECT id, name, email, password_hash, role, subtitle, department FROM users;
                    DROP TABLE users;
                    ALTER TABLE users_new RENAME TO users;
                    PRAGMA foreign_keys = ON;
                    """
                )

            ensure_column(conn, "users", "password_hash", "TEXT NOT NULL DEFAULT ''")
            ensure_column(conn, "exam_attempts", "strike_count", "INTEGER NOT NULL DEFAULT 0")
            ensure_column(conn, "exam_attempts", "max_strikes", "INTEGER NOT NULL DEFAULT 3")
            ensure_column(conn, "exam_attempts", "auto_submit_reason", "TEXT")
            ensure_column(conn, "exam_attempts", "correct_count", "INTEGER NOT NULL DEFAULT 0")
            ensure_column(conn, "exam_attempts", "total_questions", "INTEGER NOT NULL DEFAULT 0")

            existing = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
            has_indian_seed = (
                conn.execute("SELECT id FROM users WHERE id = 'stu_kamal' AND email = 'kamal.raj@drait.edu'").fetchone()
                and conn.execute("SELECT id FROM users WHERE id = 'tea_poornima' AND email = 'poornima@drait.edu'").fetchone()
                and conn.execute("SELECT code FROM courses WHERE code = 'DSA'").fetchone()
                and conn.execute("SELECT code FROM courses WHERE code = 'CLOUD COMPUTING'").fetchone()
            )
            if existing == 0 or not has_indian_seed:
                if existing > 0:
                    conn.executescript(
                        """
                        PRAGMA foreign_keys = OFF;
                        DELETE FROM proctoring_events;
                        DELETE FROM attempt_answers;
                        DELETE FROM student_results;
                        DELETE FROM exam_attempts;
                        DELETE FROM questions;
                        DELETE FROM exams;
                        DELETE FROM enrollments;
                        DELETE FROM courses;
                        DELETE FROM teacher_preferences;
                        DELETE FROM support_tickets;
                        DELETE FROM auth_sessions;
                        DELETE FROM institution_settings;
                        DELETE FROM users;
                        PRAGMA foreign_keys = ON;
                        """
                    )
                seed_data(conn)
            else:
                if not conn.execute("SELECT id FROM users WHERE role = 'ADMIN'").fetchone():
                    conn.execute(
                        "INSERT INTO users (id, name, email, password_hash, role, subtitle, department) VALUES (?, ?, ?, ?, 'ADMIN', ?, ?)",
                        ("adm_ops", "Assessment Admin", "admin@drait.edu", hash_password("admin123"), "Academic Operations", "Administration"),
                    )
                if not conn.execute("SELECT id FROM institution_settings WHERE id = 'default'").fetchone():
                    conn.execute("INSERT INTO institution_settings (id) VALUES ('default')")
            conn.commit()
        finally:
            conn.close()


def seed_data(conn: sqlite3.Connection) -> None:
    stu_pw = hash_password("student123")
    tea_pw = hash_password("teacher123")
    adm_pw = hash_password("admin123")
    users = [
        ("stu_kamal", "Kamal Raj", "kamal.raj@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS041 · Sem 5", "Computer Science"),
        ("stu_tarun", "Tarun H B", "tarun.hb@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS058 · Sem 5", "Computer Science"),
        ("stu_sohan", "Sohan H D", "sohan.hd@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS052 · Sem 5", "Computer Science"),
        ("stu_deekshith", "Deekshith B S", "deekshith.bs@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS019 · Sem 5", "Computer Science"),
        ("stu_vikas", "Vikas", "vikas@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS061 · Sem 5", "Computer Science"),
        ("stu_vijay", "Vijay", "vijay@drait.edu", stu_pw, "STUDENT", "USN 1WB23CS060 · Sem 5", "Computer Science"),
        ("tea_poornima", "Prof. Poornima", "poornima@drait.edu", tea_pw, "TEACHER", "Professor · CSE", "Computer Science"),
        ("adm_ops", "Assessment Admin", "admin@drait.edu", adm_pw, "ADMIN", "Academic Operations", "Administration"),
    ]
    conn.executemany(
        "INSERT INTO users (id, name, email, password_hash, role, subtitle, department) VALUES (?, ?, ?, ?, ?, ?, ?)",
        users,
    )

    conn.execute("INSERT INTO institution_settings (id) VALUES ('default')")

    conn.execute(
        """
        INSERT INTO teacher_preferences (
            teacher_id, default_duration, fullscreen_required, tab_switch_limit,
            suspicion_threshold, shuffle_options_default, watermark_enabled, auto_release_mcq
        ) VALUES ('tea_poornima', 45, 1, 3, 60, 0, 1, 1)
        """
    )

    courses = [
        ("DSA", "Data Structures & Algorithms", "Computer Science & Engineering", "tea_poornima", 60),
        ("JAVA", "Java Programming", "Computer Science & Engineering", "tea_poornima", 60),
        ("C", "C Programming", "Computer Science & Engineering", "tea_poornima", 60),
        ("C++", "C++ & Object-Oriented Design", "Computer Science & Engineering", "tea_poornima", 60),
        ("CLOUD COMPUTING", "Cloud Computing & Distributed Infra", "Computer Science & Engineering", "tea_poornima", 60),
        ("BIO 201", "Life Sciences", "Life Sciences", "tea_poornima", 120),
        ("CHEM 110", "Natural Sciences", "Natural Sciences", "tea_poornima", 72),
        ("STAT 202", "Mathematics", "Mathematics", "tea_poornima", 96),
    ]
    conn.executemany(
        "INSERT INTO courses (code, name, department, teacher_id, enrolled_count) VALUES (?, ?, ?, ?, ?)",
        courses,
    )

    demo_students = ["stu_kamal", "stu_tarun", "stu_sohan", "stu_deekshith", "stu_vikas", "stu_vijay"]
    enrollments = [(c_code, sid) for c_code, *_ in courses for sid in demo_students]
    conn.executemany("INSERT INTO enrollments (course_code, student_id) VALUES (?, ?)", enrollments)

    default_policy = json.dumps(
        {
            "fullscreenRequired": True,
            "tabSwitchDetection": True,
            "blockClipboard": True,
            "blockDevtools": True,
            "multiMonitorCheck": True,
            "watermarkEnabled": True,
            "shuffleQuestions": False,
            "shuffleOptions": False,
            "maxStrikes": 3,
            "suspicionThreshold": 60,
        }
    )

    exams = [
        ("exam_dsa_quiz", "DSA", "tea_poornima", "DSA · Data Structures & Algorithms Quiz", "5 multiple choice", 30, "Today, 11:00", "11:00–12:00 IST", 60, "READY", 1, 5, default_policy),
        ("exam_java_quiz", "JAVA", "tea_poornima", "JAVA · Object-Oriented Java Quiz", "5 multiple choice", 30, "Today, 14:00", "14:00–15:00 IST", 60, "READY", 1, 5, default_policy),
        ("exam_cloud_quiz", "CLOUD COMPUTING", "tea_poornima", "Cloud Computing · Architecture & Services", "5 multiple choice", 30, "Today, 16:00", "16:00–17:00 IST", 60, "READY", 1, 5, default_policy),
        ("exam_c_quiz", "C", "tea_poornima", "C · Pointers & Memory Fundamentals", "5 multiple choice", 25, "Thu, 10:00", "10:00–11:00 IST", 60, "SCHEDULED", 1, 5, default_policy),
        ("exam_cpp_quiz", "C++", "tea_poornima", "C++ · Templates & STL Quiz", "5 multiple choice", 30, "Fri, 11:30", "11:30–12:30 IST", 60, "SCHEDULED", 1, 5, default_policy),
        ("exam_bio201_midterm", "BIO 201", "tea_poornima", "Biology 201 · Midterm", "20 multiple choice", 45, "Today, 13:00", "13:00–14:00 IST", 120, "READY", 1, 20, default_policy),
        ("exam_stat202_quiz2", "STAT 202", "tea_poornima", "Statistics 202 · Quiz 2", "5 multiple choice", 30, "Thu, 09:30", "09:30–10:15 IST", 96, "SCHEDULED", 1, 5, default_policy),
        ("exam_chem110_lab", "CHEM 110", "tea_poornima", "Chemistry 110 · Lab quiz", "5 multiple choice", 25, "Fri, 14:00", "14:00–15:00 IST", 72, "SCHEDULED", 1, 5, default_policy),
        ("exam_bio201_genetics", "BIO 201", "tea_poornima", "Biology 201 · Genetics quiz", "8 multiple choice", 20, "Not scheduled", "Window not set", 120, "DRAFT", 0, 12, default_policy),
        ("exam_chem110_midterm", "CHEM 110", "tea_poornima", "Chemistry 110 · Midterm", "25 multiple choice", 60, "Today, 10:00", "10:00–11:00 IST", 72, "LIVE_ATTENTION", 1, 25, default_policy),
    ]
    conn.executemany(
        """
        INSERT INTO exams (
            id, course_code, teacher_id, title, exam_type, duration_minutes,
            starts_label, window_label, candidates_count, status, published,
            target_question_count, proctoring_policy
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        exams,
    )

    bio_questions = [
        ("Which macromolecule serves as the primary short-term energy currency inside eukaryotic cells?", ["Adenosine triphosphate (ATP)", "Deoxyribonucleic acid (DNA)", "Phospholipid bilayer", "Cholesterol"], 0),
        ("During which phase of mitosis do sister chromatids separate and move toward opposite poles?", ["Prophase", "Metaphase", "Anaphase", "Telophase"], 2),
        ("Which organelle is responsible for packaging and modifying proteins before secretion?", ["Smooth endoplasmic reticulum", "Golgi apparatus", "Peroxisome", "Centrosome"], 1),
        ("In cellular respiration, where does the citric acid (Krebs) cycle take place in eukaryotes?", ["Cytosol", "Mitochondrial matrix", "Thylakoid lumen", "Nuclear envelope"], 1),
        ("Which bond type stabilizes the complementary base pairs between the two strands of DNA?", ["Hydrogen bonds", "Peptide bonds", "Disulfide bridges", "Phosphodiester bonds"], 0),
        ("What happens to an animal cell placed in a strongly hypertonic extracellular solution?", ["It swells and lyses", "It shrinks due to net water loss", "It remains unchanged in volume", "It undergoes immediate cytokinesis"], 1),
        ("Which structure regulates the movement of substances into and out of a cell?", ["Nucleus", "Cell membrane", "Ribosome", "Golgi apparatus"], 1),
        ("Which enzyme synthesizes a complementary RNA strand from a DNA template during transcription?", ["DNA polymerase III", "RNA polymerase", "DNA helicase", "DNA ligase"], 1),
        ("Which cellular component directly carries out polypeptide translation from mRNA?", ["Lysosome", "Ribosome", "Vacuole", "Nucleolus"], 1),
        ("In photosynthesis, oxygen gas is released primarily as a byproduct of which process?", ["Splitting of water in Photosystem II", "Carbon fixation by RuBisCO", "NADPH oxidation in the Calvin cycle", "Fermentation in the stroma"], 0),
        ("Which property of phospholipids allows them to spontaneously form a bilayer in water?", ["They are fully hydrophobic", "They are amphipathic with polar heads and nonpolar tails", "They form covalent polymers in water", "They carry a net positive charge on both tails"], 1),
        ("What is the primary role of enzymes in biochemical reactions?", ["Increase the equilibrium constant of products", "Lower the activation energy barrier", "Provide permanent thermal energy to substrates", "Consume ATP on every reaction step"], 1),
        ("Which cytoskeletal fiber is primarily responsible for chromosome movement along the mitotic spindle?", ["Microtubules", "Intermediate filaments", "Collagen fibrils", "Microfilaments"], 0),
        ("Which molecule acts as the final electron acceptor in the mitochondrial electron transport chain?", ["NAD+", "Oxygen (O2)", "Pyruvate", "Carbon dioxide (CO2)"], 1),
        ("During DNA replication, why is the lagging strand synthesized discontinuously as Okazaki fragments?", ["DNA polymerase can only add nucleotides in the 5' to 3' direction", "Helicase unwinds only one strand at a time", "Primase cannot bind to adenine bases", "Topoisomerase blocks continuous synthesis"], 0),
        ("Which organelle contains hydrolytic enzymes that break down worn-out cellular components?", ["Ribosome", "Lysosome", "Chloroplast", "Nucleolus"], 1),
        ("How do competitive inhibitors decrease enzyme reaction rates?", ["By denaturing the enzyme permanently", "By binding reversibly to the active site and competing with substrate", "By increasing substrate concentration", "By cleaving peptide bonds in the substrate"], 1),
        ("Which phase of the cell cycle precedes mitosis and involves DNA replication?", ["G1 phase", "S phase", "G0 phase", "Cytokinesis"], 1),
        ("What distinguishes prokaryotic cells from eukaryotic cells?", ["Presence of a plasma membrane", "Presence of ribosomes", "Absence of a membrane-bound nucleus", "Use of DNA as genetic material"], 2),
        ("Which transport mechanism moves ions across a membrane against their concentration gradient using ATP?", ["Simple diffusion", "Facilitated diffusion", "Active transport", "Osmosis"], 2),
    ]
    for idx, (prompt, opts, correct_idx) in enumerate(bio_questions, start=1):
        conn.execute(
            "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, 'exam_bio201_midterm', ?, 'SINGLE_ANSWER', ?, ?, ?, 1)",
            (f"q_bio_{idx}", idx, prompt, json.dumps(opts), correct_idx),
        )

    stat_questions = [
        ("For a normal distribution, approximately what percentage of observations fall within one standard deviation of the mean?", ["50%", "68%", "95%", "99.7%"], 1),
        ("Which measure of central tendency is least sensitive to extreme outliers?", ["Arithmetic mean", "Median", "Range", "Variance"], 1),
        ("If two events A and B are mutually exclusive and P(A)=0.3, P(B)=0.4, what is P(A or B)?", ["0.12", "0.70", "0.10", "0.58"], 1),
        ("A p-value of 0.02 compared against alpha = 0.05 indicates:", ["Fail to reject the null hypothesis", "Reject the null hypothesis at the 5% level", "Accept the null hypothesis as proven", "The sample size is invalid"], 1),
        ("Which sampling method guarantees equal representation across predefined subgroups?", ["Convenience sampling", "Stratified random sampling", "Snowball sampling", "Voluntary response sampling"], 1),
    ]
    for idx, (prompt, opts, correct_idx) in enumerate(stat_questions, start=1):
        conn.execute(
            "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, 'exam_stat202_quiz2', ?, 'SINGLE_ANSWER', ?, ?, ?, 1)",
            (f"q_stat_{idx}", idx, prompt, json.dumps(opts), correct_idx),
        )

    chem_questions = [
        ("What is the pH of a neutral aqueous solution at 25 degrees Celsius?", ["0", "7", "10", "14"], 1),
        ("Which subatomic particle determines the atomic number and identity of an element?", ["Neutron", "Proton", "Valence electron", "Positron"], 1),
        ("What type of chemical bond involves the sharing of electron pairs between atoms?", ["Ionic bond", "Covalent bond", "Metallic lattice", "London dispersion only"], 1),
        ("According to Boyle's Law at constant temperature, if gas volume is halved, pressure:", ["Halves", "Doubles", "Remains constant", "Drops to zero"], 1),
        ("Which indicator turns bright pink in basic phenolphthalein titration solutions?", ["Methyl orange", "Phenolphthalein", "Litmus red", "Starch"], 1),
    ]
    for idx, (prompt, opts, correct_idx) in enumerate(chem_questions, start=1):
        conn.execute(
            "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, 'exam_chem110_lab', ?, 'SINGLE_ANSWER', ?, ?, ?, 1)",
            (f"q_chem_{idx}", idx, prompt, json.dumps(opts), correct_idx),
        )

    genetics_questions = [
        ("In a monohybrid cross between two heterozygous individuals (Aa x Aa), what is the expected phenotypic ratio?", ["1:1", "3:1", "9:3:3:1", "2:1"], 1),
        ("Which term describes having two identical alleles at a specific genetic locus?", ["Heterozygous", "Homozygous", "Hemizygous", "Polygenic"], 1),
        ("Which nucleic acid carries specific amino acids to the ribosome during translation?", ["mRNA", "tRNA", "rRNA", "snRNA"], 1),
        ("A point mutation that changes a codon into a stop codon is called a:", ["Silent mutation", "Missense mutation", "Nonsense mutation", "Frameshift insertion"], 2),
        ("Which Mendelian principle states that alleles of different genes assort independently during gamete formation?", ["Law of Dominance", "Law of Independent Assortment", "Law of Epistasis", "Hardy-Weinberg Equilibrium"], 1),
        ("What technique is used to amplify a specific segment of DNA exponentially in vitro?", ["Gel electrophoresis", "Polymerase chain reaction (PCR)", "Western blotting", "Centrifugation"], 1),
        ("In X-linked recessive inheritance, a carrier mother and unaffected father have what chance of an affected son?", ["0%", "25% of all children (50% of sons)", "75%", "100%"], 1),
        ("Which enzyme joins Okazaki fragments on the lagging strand?", ["DNA helicase", "DNA ligase", "Primase", "Reverse transcriptase"], 1),
    ]
    for idx, (prompt, opts, correct_idx) in enumerate(genetics_questions, start=1):
        conn.execute(
            "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, 'exam_bio201_genetics', ?, 'SINGLE_ANSWER', ?, ?, ?, 1)",
            (f"q_gen_{idx}", idx, prompt, json.dumps(opts), correct_idx),
        )

    engineering_question_sets = {
        "exam_dsa_quiz": [
            ("What is the worst-case time complexity of searching for an element in a balanced Binary Search Tree (AVL / Red-Black)?", ["O(1)", "O(log n)", "O(n)", "O(n log n)"], 1),
            ("Which data structure uses LIFO (Last In, First Out) ordering for element removal?", ["Queue", "Stack", "Min-Heap", "Hash Table"], 1),
            ("Which graph traversal algorithm guarantees the shortest path in an unweighted graph?", ["Depth-First Search (DFS)", "Breadth-First Search (BFS)", "Kruskal's Algorithm", "Topological Sort"], 1),
            ("In a min-heap array (0-indexed), what is the index of the left child of node at index i?", ["2i", "2i + 1", "2i + 2", "(i - 1) / 2"], 1),
            ("Which sorting algorithm has an average-case time complexity of O(n log n) and uses divide-and-conquer with merging?", ["Insertion Sort", "Bubble Sort", "Merge Sort", "Selection Sort"], 2),
        ],
        "exam_java_quiz": [
            ("Which keyword prevents a Java class from being subclassed (inherited)?", ["static", "abstract", "final", "volatile"], 2),
            ("Which Java collection guarantees unique elements with O(1) average lookup and no guaranteed iteration order?", ["ArrayList", "HashSet", "TreeMap", "LinkedList"], 1),
            ("What is the entry point method signature required for running a standalone Java application?", ["public void main(String args)", "public static void main(String[] args)", "private static int main(String[] args)", "void static main()"], 1),
            ("Which mechanism allows a subclass in Java to provide a specific implementation of a method declared in its superclass?", ["Method Overloading", "Method Overriding", "Encapsulation", "Constructor Chaining"], 1),
            ("Which Java interface must an object implement to be used inside a try-with-resources statement?", ["Serializable", "Comparable", "AutoCloseable", "Cloneable"], 2),
        ],
        "exam_c_quiz": [
            ("In C, which operator returns the memory address of a variable?", ["*", "&", "->", "%"], 1),
            ("Which standard library function allocates a block of memory on the heap and initializes all bytes to zero?", ["malloc()", "calloc()", "realloc()", "free()"], 1),
            ("What does sizeof(char) evaluate to in standard C?", ["1 byte", "2 bytes", "4 bytes", "Compiler dependent"], 0),
            ("Which keyword prevents a global variable in C from being accessed outside its translation unit (source file)?", ["extern", "auto", "static", "register"], 2),
            ("What is the result of dereferencing a NULL pointer in C?", ["Returns 0 safely", "Undefined behavior (typically segmentation fault)", "Allocates memory automatically", "Compile-time syntax error"], 1),
        ],
        "exam_cpp_quiz": [
            ("Which C++ feature binds a function call to the overridden method of the actual derived object at runtime?", ["Function overloading", "Virtual functions (dynamic dispatch)", "Inline expansion", "Friend functions"], 1),
            ("In C++ RAII (Resource Acquisition Is Initialization), when is a local object's destructor automatically invoked?", ["Only when delete is called", "When the object goes out of scope", "At program startup", "Never for stack objects"], 1),
            ("Which C++ smart pointer enforces sole ownership and cannot be copied (only moved)?", ["std::shared_ptr", "std::weak_ptr", "std::unique_ptr", "std::auto_ptr"], 2),
            ("Which STL container provides contiguous memory storage and O(1) amortized push_back()?", ["std::list", "std::vector", "std::set", "std::deque"], 1),
            ("What does the 'const' qualifier after a member function signature indicate in C++?", ["The function returns a constant pointer", "The member function cannot modify non-mutable data members of *this", "The function can only be called once", "The function is evaluated at compile time only"], 1),
        ],
        "exam_cloud_quiz": [
            ("Which cloud service model provides virtualized compute, storage, and networking while the customer manages the OS and applications?", ["SaaS (Software as a Service)", "PaaS (Platform as a Service)", "IaaS (Infrastructure as a Service)", "FaaS (Function as a Service)"], 2),
            ("What is the primary purpose of an Auto Scaling Group paired with a Load Balancer in cloud architecture?", ["Encrypt SQLite files locally", "Adjust compute capacity dynamically and distribute incoming traffic across healthy instances", "Replace DNS resolution", "Disable container orchestration"], 1),
            ("Which technology packages an application and its dependencies into an isolated, lightweight user-space unit sharing the host OS kernel?", ["Type-1 Hypervisor VM", "Container (e.g., Docker / OCI)", "Bare-metal RAID", "VLAN trunking"], 1),
            ("In cloud storage systems, what does S3/Object Storage offer compared to local instance block storage?", ["Ephemeral disk cleared on reboot", "High-durability, REST-accessible unstructured object storage decoupled from compute lifecycle", "Direct L1 CPU cache access", "Kernel-level swap memory"], 1),
            ("What is the Shared Responsibility Model in public cloud computing?", ["The cloud provider manages physical/infrastructure security while the customer secures data, IAM, and OS/app configurations", "Customers own physical data centers", "Cloud providers guarantee zero application bugs", "All compliance is disabled in staging"], 0),
        ],
    }

    for eid, qlist in engineering_question_sets.items():
        prefix = eid.replace("exam_", "q_")
        for idx, (prompt, opts, correct_idx) in enumerate(qlist, start=1):
            conn.execute(
                "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, ?, ?, 'SINGLE_ANSWER', ?, ?, ?, 1)",
                (f"{prefix}_{idx}", eid, idx, prompt, json.dumps(opts), correct_idx),
            )

    now = utc_now()
    conn.execute(
        """
        INSERT INTO exam_attempts (
            id, exam_id, student_id, active_session_token, started_at, expires_at,
            status, suspicion_score, strike_count, max_strikes, max_score, total_questions,
            question_order_json, option_maps_json
        ) VALUES (?, 'exam_chem110_midterm', 'stu_tarun', 'live_tok_024', ?, ?, 'FLAGGED', 20, 1, 3, 25, 25, '[]', '{}')
        """,
        ("att_live_024", utc_iso(now - timedelta(minutes=35)), utc_iso(now + timedelta(minutes=25))),
    )
    conn.execute(
        """
        INSERT INTO exam_attempts (
            id, exam_id, student_id, active_session_token, started_at, expires_at,
            status, suspicion_score, strike_count, max_strikes, max_score, total_questions,
            question_order_json, option_maps_json
        ) VALUES (?, 'exam_chem110_midterm', 'stu_sohan', 'live_tok_051', ?, ?, 'IN_PROGRESS', 0, 0, 3, 25, 25, '[]', '{}')
        """,
        ("att_live_051", utc_iso(now - timedelta(minutes=34)), utc_iso(now + timedelta(minutes=26))),
    )
    conn.execute(
        "INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, resolved, created_at) VALUES ('evt_024_1', 'att_live_024', 'CONNECTION_INTERRUPTED', 'AMBER', 5, 'Tarun H B · Network drop for 14s · Reconnected', 0, ?)",
        (utc_iso(now - timedelta(minutes=4)),),
    )
    conn.execute(
        "INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, resolved, created_at) VALUES ('evt_024_2', 'att_live_024', 'TAB_SWITCH', 'AMBER', 15, 'Tarun H B · Window lost focus for 6.2s (Strike 1/3)', 0, ?)",
        (utc_iso(now - timedelta(minutes=2)),),
    )

    results = [
        ("res_bio_lab", "stu_kamal", None, "BIO 201", "Biology 201 · Lab report", "15 Sep 2026", "15 Sep", None, 20.0, "NEEDS_GRADING", "Submitted · Grade pending", None),
        ("res_bio_quiz1", "stu_kamal", None, "BIO 201", "Biology 201 · Quiz 1", "14 Sep 2026", "14 Sep", 18.0, 20.0, "RELEASED", "Strong grasp of cell transport pathways.", None),
        ("res_chem_quiz2", "stu_tarun", None, "CHEM 110", "Chemistry 110 · Quiz 2", "15 Sep 2026", "15 Sep", 19.0, 20.0, "AWAITING_APPROVAL", "Well-balanced stoichiometry derivations.", None),
        ("res_bio_lab_deekshith", "stu_deekshith", None, "BIO 201", "Biology 201 · Lab report", "15 Sep 2026", "15 Sep", None, 20.0, "NEEDS_GRADING", "", None),
        ("res_bio_quiz1_vikas", "stu_vikas", None, "BIO 201", "Biology 201 · Quiz 1", "14 Sep 2026", "14 Sep", 17.0, 20.0, "RELEASED", "Consistent accuracy across cellular metabolism items.", None),
        ("res_bio_quiz1_vijay", "stu_vijay", None, "BIO 201", "Biology 201 · Quiz 1", "14 Sep 2026", "14 Sep", 19.0, 20.0, "RELEASED", "Excellent analytical responses.", None),
    ]
    conn.executemany(
        """
        INSERT INTO student_results (
            id, student_id, exam_id, course_code, title, submitted_label,
            completed_date, score, max_score, status, feedback, attempt_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        results,
    )

    tickets = [
        (
            "tkt_stu_demo1",
            "stu_kamal",
            "STUDENT",
            "Technical / Fullscreen",
            "Accidental OS notification during practice check",
            "A system update popup appeared while testing readiness. Requesting confirmation that notifications won't cause permanent lockout.",
            "MEDIUM",
            "IN_REVIEW",
            "Reviewed by Academic Operations: Prof. Poornima can immediately reset accidental strikes via Re-enable student.",
            utc_iso(now - timedelta(hours=3)),
            utc_iso(now - timedelta(hours=2)),
        ),
        (
            "tkt_tea_demo1",
            "tea_poornima",
            "TEACHER",
            "Roster / Exam Setup",
            "Add transfer students to BIO 201 Midterm",
            "Confirmed enrollment for Kamal Raj, Tarun H B, Sohan H D, Deekshith B S, Vikas, and Vijay before exam start.",
            "HIGH",
            "OPEN",
            "",
            utc_iso(now - timedelta(minutes=45)),
            utc_iso(now - timedelta(minutes=45)),
        ),
    ]
    conn.executemany(
        """
        INSERT INTO support_tickets (
            id, created_by, reporter_role, category, subject, description,
            priority, status, admin_reply, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        tickets,
    )
