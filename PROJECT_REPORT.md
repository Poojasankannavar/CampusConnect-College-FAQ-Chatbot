# College/University FAQ Chatbot
### MCA Mini-Project Report | Demonstration build

## 1. Introduction

Students commonly need quick answers about admissions, courses, fees, examinations, and campus services. CampusConnect is a full-stack FAQ application with student/admin accounts, a management dashboard, student chat history, multilingual FAQ matching, and review of unanswered questions. Its explainable NLP-style matching uses token and phrase similarity; it is not a trained AI or LLM.

## 2. Problem Statement

Students may need to search multiple notices or contact offices for routine information. A simple, accessible interface can make frequently requested information easier to find while directing students to college offices when the information is not available. This demonstration uses generic sample information and does not represent any specific institution.

## 3. Objectives

- Build a responsive web chat interface for common student questions.
- Support student and administrator authentication with role-protected management APIs.
- Match English and Hindi questions and expose a confidence score with each answer.
- Maintain FAQs, user roles, chat history, feedback, analytics, and unanswered-question status.
- Keep data in editable local JSON files without an external database.

## 4. Technologies Used

React, Vite, JavaScript, HTML, CSS, Node.js, Express, CORS, dotenv, Node.js crypto (`scrypt` and HMAC-SHA256), JSON files, and Node's built-in test runner. No external database or paid API is required.

## 5. System Architecture

```text
Student / Admin browser (React + Vite)
        | JSON API; signed bearer token for protected actions
        v
Express API ---- scrypt password hashes / expiring HMAC tokens
        |---- multilingual similarity matching
        +----> backend/data/users.json
        +----> backend/data/faqs.json
        +----> backend/data/conversations.json
        +----> backend/data/feedback.json and unanswered.json
```

Public registration always creates a student account. Admin credentials are seeded from private environment variables. The API validates requests and enforces access by role. JSON files store profiles, FAQs, conversations, feedback, unmatched queries, and revoked sessions. The local file store is appropriate for a demonstration; it is not a multi-instance production database.

## 6. Main Modules

1. **FAQ data:** Categories and sample answers for admissions, courses, fees, eligibility, exams, placements, hostel, library, contact, working hours, ID cards, and attendance.
2. **Authentication and authorization:** Hashes passwords with scrypt, signs expiring sessions, supports logout/password change, and protects administrator routes.
3. **FAQ and NLP services:** Supports FAQ CRUD, Hindi/English text, language detection, similarity scoring, confidence threshold, and fallback logging.
4. **Student and admin interfaces:** Provides responsive chat, feedback, history, dashboard analytics, unanswered-question review, and role management.
5. **Local records:** Stores application data in JSON files without a database.

## 7. Working Methodology

The backend normalizes text, removes common stop words, and compares question tokens with English/Hindi FAQ keywords and question text. It returns a match only above a confidence threshold; otherwise it responds with a translated fallback and records the query. Authenticated student chat entries are scoped to that account. Administrators can edit FAQs and resolve unmatched queries.

## 8. Testing

The backend integration suite passed using an ephemeral local HTTP server. It covers registration and password policies, role enforcement, multilingual matching/confidence, unknown questions, history isolation, feedback, analytics, FAQ CRUD, unanswered-question resolution, and session invalidation. The frontend production build also completed successfully with Vite. No external deployment or institutional acceptance is claimed.

## 9. Results

The deliverable demonstrates role-based accounts, FAQ administration, confidence-scored multilingual matching, and local analytics/history. Sample college responses must be replaced with confirmed institutional information. File persistence can be ephemeral on free hosting and is not suitable for high-volume concurrent service.

## 10. Future Enhancements

- Replace sample entries with reviewed, institution-specific FAQ content.
- Migrate JSON files to durable, transactional storage if the service needs concurrent users or production reliability.
- Add account recovery, email verification, audit logs, and security review for institutional deployment.
- Add accessibility and usability review with students and staff.
- Consider multilingual FAQs and richer search after evaluating real user queries.

## 11. Conclusion

CampusConnect demonstrates full-stack student support with explainable bilingual matching, protected administration, feedback, and reporting while retaining JSON storage. Accurate institutional content, durable storage, and operational security review remain necessary for real-world adoption.
