# Rider languages and small-screen chat

The local rider interface and text chat support English, Spanish, Simplified Chinese, Traditional Chinese, Vietnamese, Tagalog and Persian. The selected language is saved in the browser. Fixed labels use shared translation catalogs. The chat handler translates free text for its existing English tools and translates the final prose back to the selected language. Voice input remains English.

On short, narrow screens the rider navigation labels wrap within their buttons. The active conversation indicator retains its screen-reader label while leaving room for the language picker and New Chat.

## Local verification

Mocked Edge tests used a 320 × 568 CSS-pixel viewport with a simulated keyboard reducing the visible height to 348 pixels. All seven languages retained 146 pixels of conversation history while typing. With the trip form open, English, Spanish, Vietnamese and Tagalog retained 106 pixels. Both Chinese variants and Persian retained 126 pixels. The minimum required height was 80 pixels. The language picker, New Chat, text input and send control remained inside the visible viewport with at least 44 × 44 pixel targets.

The language suite also checked the desktop layout, Persian text direction, draft and address preservation, request language, starting a new chat and reloading the preference. The mobile composer suite passed at 13 viewport sizes. Keyboard navigation passed at three widths. All 159 backend tests passed.

Physical keyboards on mobile devices, native on-screen keyboards, and VoiceOver were outside the layout verification.

## Live model retest of fare and eligibility

The local handler checks provider-specific fare quotes against the record before translation. A draft that omits units or adds an unrecorded billing period gets a bounded rewrite and then a recorded-facts fallback. Common compound fares are translated as a unit. The handler distinguishes a recorded application requirement from a provider's final eligibility decision. Named-provider booking answers now retain the recorded price when a rider asks about both cost and applying.

The original seven rider questions ran through the local chat handler with live Bedrock Claude Haiku 4.5. Each rider described being 65, living in Concord and needing a ride to a clinic. The synthetic Cedar Ride record specified $3.25 per rider per one-way trip, Concord residency, and age 65 or older. The provider decides eligibility. The record had no application requirement on file. Database operations used a local test double.

| Rider language | Fare in the final reply |
| --- | --- |
| English | $3.25 per rider per one-way trip |
| Spanish | $3.25 por persona por trayecto de ida |
| Simplified Chinese | 每人单程 $3.25 |
| Traditional Chinese | 每人單程 $3.25 |
| Vietnamese | $3.25 mỗi người cho một lượt đi |
| Tagalog | $3.25 bawat tao para sa biyaheng isang direksiyon |
| Persian | $3.25 برای هر نفر در هر سفر یک‌طرفه |

All seven replies used the selected language, included both eligibility conditions, left confirmation to the provider and omitted application instructions. An intermediate Tagalog reply used a word for drivers. After protecting the passenger term, a separate live rerun used “mga pasahero” in the reply and provider details.

All 164 backend tests passed, as did both type checks, the frontend build, the secrets scan and mocked Edge regressions for languages, provider details and application timelines. The live model retest used one synthetic case per language, without native-speaker review.

## Production release on December 11

Amplify job 133 completed build, deploy and verification for `6ff6284` on master. Edge loaded the released frontend from https://optimat.us/ at 320 and 1280 pixels and passed the seven-language regression with simulated API responses. The production API returned HTTP 200 for its health check and HTTP 400 for an unsupported rider language. These production checks did not create a passenger conversation.

The chat Lambda reported Active and Successful with the tested ZIP SHA-256 `2Ml4H4EWL2zgVrH0Au4esvqjI9uZ2/f/zfW9ZCHAHlw=`. Its update used the pre-release RevisionId. The previous frontend was Amplify job 132 at `78e2a98`. The verified frontend archive, previous Lambda ZIP, pre-release Git bundle and rollback instructions are retained locally in `infra/.aws-sam/rider-languages-20261211.3T6ufD/`. A production rollback was not exercised.
