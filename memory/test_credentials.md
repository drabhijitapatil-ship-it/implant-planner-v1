# Test Credentials

## Login Credentials (use `identifier` field for login)

### Admin / Implant In-Charge
- **Identifier**: `Abhijit.patil` (or `Abhijit.patil@dental.edu`)
- **Password**: `Admin@123`
- **Role**: `implant_incharge` (seeded value in backend/server.py; acts as institutional admin)
- **Name**: Dr. Abhijit Patil

### Student
- **Identifier**: `Gaurav.pandey` (or `Gaurav.pandey@student.dental.edu`)
- **Password**: `Student@123`
- **Role**: `student`

### Supervisor
- **Identifier**: `Paresh.gandhi` (or `Paresh.gandhi@dental.edu`)
- **Password**: `Supervisor@123`
- **Role**: `supervisor`

## API Endpoints
- Login: `POST /api/auth/login` with `{"identifier": "...", "password": "..."}`
- Backend URL: Same as EXPO_PUBLIC_BACKEND_URL with `/api` prefix

### Student (used as Case Assistant in tests)
- **Identifier**: `Aaditya.patil`
- **Password**: `Student@123`
- **Role**: `student` — assistant on case "Assistant Flow Patient" (pid 6ab4bb620dc6e3397a201fa6)

### Nurse (read-only)
- **Identifier**: `Nurse.1`  **Password**: `Nurse@123`  **Role**: `nurse`

### Patient Photograph / Case Album test case
- Completed case `69cfb036a19e1d1819e0f6fd` ("Test Approval Patient") — album unlocked; backend suite `backend/tests/test_iter457_case_photos.py`.
