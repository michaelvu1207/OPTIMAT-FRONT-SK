# Korean, Russian and Arabic for riders

Added three languages to the rider interface and two-way text chat. Arabic uses right-to-left layout with isolated names, addresses and phone numbers. Calendar days stay in visual arrow-key order. Voice input remains English.

## Local results

- All 177 backend tests passed. Both type checks, frontend build, secret scan and diff review passed. Each new catalog covers 249 keys with matching placeholders.
- Edge passed language switching at 320 and 1280 px. Also passed provider details, navigation, mobile composer, scheduling, age, grouped answers and address suggestions with external services simulated.
- Walnut Creek Medical Center to BART-Walnut Creek passed in English at three sizes and Arabic at 320×568, 390×664 and 664×390. Checked focus, labels, keyboard date selection, required fields, time submission and Arabic manual time. Used a static build after the dev server reloaded during lazy calendar import.
- Live Bedrock translation through local code used one synthetic fare case per added language. All preserved Concord, age 65+, provider discretion and $3.25 per passenger one way.
- Screen-reader checks cover accessible names and focus. Spoken output, physical phones and tablets, and native-speaker review remain unverified.

## Release

Deployed 6ab9ac1 on December 20 (Pacific). Verified the previous chat bundle against the production download and retained rollback.zip. Updated code with a revision guard. The active Lambda matched the candidate SHA-256 and the health check passed. Amplify master job 137 succeeded.

Edge loaded optimat.us at 320 and 1280 px. All ten language choices, draft preservation, language in submitted requests and preference persistence passed. Provider details passed at both widths. The English and Arabic calendar route passed at the six local viewport and language combinations. These browser tests used simulated external APIs.

The production chat API passed ko, ru and ar through language validation to the missing-conversation check (404) and rejected an unsupported language (400). These tests created no production conversations. Live translation was exercised separately from the local client against Bedrock.
