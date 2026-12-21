<script>
    import RiderLanguageSelect from './RiderLanguageSelect.svelte';
    import TripScheduleInput from './TripScheduleInput.svelte';
    import { riderLanguage, t } from '$lib/riderLanguage';
    import { onMount, createEventDispatcher, tick } from 'svelte';
    import { containDialogTab } from '$lib/utils/dialogFocus.js';
    import { fade, fly, slide } from 'svelte/transition';
    import MicIcon from '@lucide/svelte/icons/mic';
    import SquareIcon from '@lucide/svelte/icons/square';
    import { serviceZoneManager } from '../lib/serviceZoneManager.js';
    import { riderProgramName } from '../../infra/lambda/_shared/rider-terminology';
    import ProviderCard from './ProviderCard.svelte';
    import ProviderDetails from './ProviderDetails.svelte';
    import RoutePlanner from './RoutePlanner.svelte';
    import TripLocationInput from './TripLocationInput.svelte';
    import TransitCard from './TransitCard.svelte';
    import FeedbackPrompt from './FeedbackPrompt.svelte';
    import { marked } from 'marked';
    import createDOMPurify from 'dompurify';
    import { browser } from '$app/environment';
    import {
        checkChatHealth,
        createConversation,
        sendChatMessage,
        saveConversationAsExample,
        getProviderServiceZone,
        transcribeAudio,
    } from '$lib/api';

    const escapeHtml = (value) => String(value || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

    function safeLinkHref(value) {
      const href = String(value || '').trim();
      return /^(https?:|mailto:|tel:)/i.test(href) ? href : null;
    }

    // Marked creates the formatting, while raw HTML and unsafe protocols are
    // rejected here and DOMPurify performs the final browser-side sanitation.
    marked.setOptions({
        breaks: true,
        gfm: true
    });
    marked.use({
      renderer: {
        html(token) {
          return escapeHtml(token.text);
        },
        link(token) {
          const href = safeLinkHref(token.href);
          const label = this.parser.parseInline(token.tokens || []);
          if (!href) return label;
          const external = /^https?:/i.test(href);
          return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
        },
        image(token) {
          const href = /^https?:/i.test(String(token.href || '')) ? token.href : null;
          return href ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(token.text || '')}">` : escapeHtml(token.text || '');
        }
      }
    });

    const purifier = browser ? createDOMPurify(window) : null;

    function linkifyContactText(html) {
      if (!browser) return html;
      const documentFragment = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
      const walker = documentFragment.createTreeWalker(documentFragment.body, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      const contactPattern = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})/gi;

      for (const node of nodes) {
        if (node.parentElement?.closest('a, code, pre')) continue;
        const text = node.textContent || '';
        contactPattern.lastIndex = 0;
        if (!contactPattern.test(text)) continue;
        contactPattern.lastIndex = 0;
        const fragment = documentFragment.createDocumentFragment();
        let lastIndex = 0;
        for (const match of text.matchAll(contactPattern)) {
          const value = match[0];
          const start = match.index || 0;
          fragment.append(text.slice(lastIndex, start));
          const anchor = documentFragment.createElement('a');
          const isEmail = value.includes('@');
          const digits = value.replace(/\D/g, '');
          anchor.href = isEmail ? `mailto:${value}` : `tel:${digits.length === 10 ? `+1${digits}` : `+${digits}`}`;
          anchor.textContent = value;
          fragment.append(anchor);
          lastIndex = start + value.length;
        }
        fragment.append(text.slice(lastIndex));
        node.replaceWith(fragment);
      }
      return documentFragment.body.innerHTML;
    }

    // Render markdown to HTML
    function renderMarkdown(content) {
        if (!content) return '';
        const rendered = marked.parse(content);
        if (!purifier) return rendered;
        const sanitized = purifier.sanitize(rendered, { ADD_ATTR: ['target', 'rel'] });
        return purifier.sanitize(linkifyContactText(sanitized), { ADD_ATTR: ['target', 'rel'] });
    }

    export let onProvidersFound = null;
    export let onProviderSelect = null;
    export let mapSelectedProvider = null;
    export let isPhone = false;
    let examplesExpanded = false;

    function normalizeChatRole(role) {
        const value = (role || '').toString().toLowerCase();
        if (value === 'assistant' || value === 'ai') return 'ai';
        if (value === 'user' || value === 'human') return 'human';
        if (value === 'system') return 'system';
        return role;
    }

    function normalizeReplayConfig(raw) {
        const cfg = raw && typeof raw === 'object' ? raw : {};
        return {
            auto_advance: cfg.auto_advance ?? cfg.autoAdvance ?? false,
            delay_ms: cfg.delay_ms ?? cfg.delayMs ?? 2000,
            typewriter_effect: cfg.typewriter_effect ?? cfg.showTypewriter ?? true,
            highlight_tool_calls: cfg.highlight_tool_calls ?? cfg.highlightToolCalls ?? true
        };
    }

    function safeParseAttachmentData(value) {
        if (typeof value !== 'string') return value;
        try {
            return JSON.parse(value);
        } catch {
            return value;
        }
    }

    function getMessageAttachments(messageId) {
        return messageAttachments.get(messageId) || [];
    }

    function addressChoiceKey(place) {
        const normalize = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
        return JSON.stringify([place.role, normalize(place.address), normalize(place.name), normalize(place.building)]);
    }

    function getAddressPlaces(attachments) {
        const places = attachments.flatMap(data => Array.isArray(data.places)
            ? data.places.map(place => ({ ...place, role: place?.role || data.role }))
            : []);
        const normalized = places.map((place) => ({
            address: place?.formattedAddress || place?.address || '',
            name: place?.displayName?.text || place?.name || '',
            location: place?.location || null,
            placeType: place?.place_type || null,
            selectable: place?.selectable !== false,
            role: place?.role || null,
            building: place?.building || '',
            sourceUrl: typeof place?.source_url === 'string' && /^https:\/\//i.test(place.source_url) ? place.source_url : null,
            verificationStatus: place?.verification_status || null
        })).filter((p) => p.address);
        normalized.sort((a, b) => Number(b.verificationStatus === 'official') - Number(a.verificationStatus === 'official'));
        return normalized;
    }

    function buildAddressCards(chatMessages, attachmentsByMessage) {
        const cards = new Map();
        const seen = new Set();
        // Walk newest first so a reissued candidate appears with the current answer.
        for (const message of [...chatMessages].reverse()) {
            const searches = (attachmentsByMessage.get(message.id) || [])
                .filter(item => item.type === 'address_search')
                .map(item => safeParseAttachmentData(item.data) || {});
            if (!searches.length) continue;
            const candidates = getAddressPlaces(searches);
            const visibleCounts = new Map();
            const places = candidates.filter(place => {
                const key = addressChoiceKey(place);
                const count = visibleCounts.get(place.role) || 0;
                if (seen.has(key) || count >= 5) return false;
                seen.add(key);
                visibleCounts.set(place.role, count + 1);
                return true;
            });
            const hasDestination = places.some(place => place.role === 'destination');
            const destinationHadCandidates = candidates.some(place => place.role === 'destination');
            cards.set(message.id, {
                places,
                pendingDestination: (hasDestination || !destinationHadCandidates) && searches.some(data =>
                    data.role === 'destination' && ['verification_required', 'confirmation_required'].includes(data.status)
                ),
                showManualEntry: places.length > 0 || candidates.length === 0,
            });
        }
        return cards;
    }

    let manualAddressMessageId = null;
    let manualAddress = '';
    let manualAddressRole = 'destination';

    async function enterAddress(messageId, places) {
        manualAddressMessageId = messageId;
        manualAddressRole = places.length && places.every(place => place.role === 'pickup') ? 'pickup' : 'destination';
        manualAddress = '';
        await tick();
        document.getElementById(`manual-address-${messageId}`)?.focus();
    }

    async function confirmManualAddress(messageId) {
        if (!manualAddress.trim()) return;
        const address = manualAddress.trim();
        const sent = await handleSubmit(`Use ${address} as my ${manualAddressRole}.`, {}, $riderLanguage === 'en' ? '' : `${$t(manualAddressRole === 'pickup' ? 'Pickup selected' : 'Destination selected')}: ${address}`);
        if (sent) manualAddressMessageId = null;
    }

    function addressChoiceLabel(place) {
        return [place.name !== place.address ? place.name : '', place.building, place.address].filter(Boolean).join(', ');
    }

    async function selectAddressPlace(place, role) {
        if (loading || !serverOnline || initializing || !conversationId || isViewingExample || !place.selectable) return;
        const selectedConversationId = conversationId;
        const previous = selectedAddresses.get(role);
        selectedAddresses = new Map(selectedAddresses).set(role, { key: addressChoiceKey(place), pending: true });
        const label = role === 'pickup' ? 'pickup' : 'destination';
        const sent = await handleSubmit(`Use ${addressChoiceLabel(place)} as my ${label}.`, {}, $riderLanguage === 'en' ? '' : `${$t(label === 'pickup' ? 'Pickup selected' : 'Destination selected')}: ${addressChoiceLabel(place)}`);
        if (conversationId !== selectedConversationId) return;
        if (!sent) {
            const restored = new Map(selectedAddresses);
            if (previous) restored.set(role, previous);
            else restored.delete(role);
            selectedAddresses = restored;
            return;
        }
        selectedAddresses = new Map(selectedAddresses).set(role, { key: addressChoiceKey(place), pending: false });
        responseAnnouncement = `${$t(role === 'pickup' ? 'Pickup selected' : 'Destination selected')}: ${place.address}. ${$t('New response available in the conversation.')}`;
        dispatch('addressFound', {
            address: place.address,
            messageRole: 'attachment_selection',
            tripRole: role,
            location: place.location,
            placeName: place.name || null
        });
    }

    function getAttachmentData(messageId, type) {
        const attachments = getMessageAttachments(messageId);
        const attachment = attachments.find(att => att.type === type);
        if (!attachment?.data) return null;
        return safeParseAttachmentData(attachment.data);
    }

    const dispatch = createEventDispatcher();

    function emitProvidersFound(providerData) {
        if (typeof onProvidersFound === 'function') {
            onProvidersFound({ detail: providerData });
        }
    }

    // Typewriter effect component
    function typewriterAction(node, { text, maxDuration = 2000, messageId, onComplete = null }) {
        let i = 0;
        let currentText = '';
        let timeoutId;
        let isDestroyed = false;

        // Calculate simple speed to fit within maxDuration
        const availableTime = maxDuration - 100; // subtract initial delay
        const speed = Math.max(5, availableTime / text.length); // minimum 5ms per character

        // Add typing indicator to the set
        typingMessages.add(messageId);
        typingMessages = typingMessages; // Trigger reactivity

        function type() {
            if (isDestroyed || i >= text.length) {
                // Remove typing indicator
                typingMessages.delete(messageId);
                typingMessages = typingMessages; // Trigger reactivity
                if (onComplete) onComplete();
                return;
            }

            currentText += text.charAt(i);
            node.textContent = currentText;
            i++;

            timeoutId = setTimeout(type, speed);
        }

        // Start typing with a small delay to allow the message to appear first
        timeoutId = setTimeout(type, 100);

        return {
            destroy() {
                isDestroyed = true;
                if (timeoutId) clearTimeout(timeoutId);
                typingMessages.delete(messageId);
                typingMessages = typingMessages; // Trigger reactivity
            }
        };
    }

    const starterGreeting = "Hi! I help seniors and people with disabilities find transportation in Contra Costa County. Choose an option below, or type your question.";
    const starterOptions = [
      {
        label: 'Find accessible transportation',
        opensTripForm: true
      },
      {
        label: 'Provider information',
        message: "I'd like information about a transportation provider. Please ask for the provider's name and what I would like to know."
      }
    ];

    let messages = [
      {
        role: 'ai',
        content: starterGreeting,
        id: 'initial-greeting'
      }
    ];

    const messageSuggestion = "Start search here.";
    let userInput = '';
    let loading = false; // For message sending
    let initializing = true; // For initial conversation setup
    let error = null;
    let serverOnline = false;
    let conversationId = null;
    let isRecording = false;
    let isTranscribing = false;
    let mediaRecorder = null;
    let recordingStream = null;
    let audioChunks = [];
    let messageInputElement = null;
    let sendButtonElement = null;
    let composerElement = null;
    let chatWindowElement = null;
    let followingLatestMessage = true;
    let unreadResponse = false;
    let responseAnnouncement = '';
    let activeChatController = null;
    let statusMessage = '';
    let shouldRestoreComposerFocus = false;

    // Save as example functionality
    let savingAsExample = false;
    let showExampleForm = false;
    let saveExampleSuccess = false;
    let exampleForm = {
      title: '',
      description: ''
    };

    // Example viewing functionality
    let isViewingExample = false;
    let currentExample = null;
    let isLoadingExample = false;
    let examplePlaybackPaused = false;
    let currentExampleIndex = 0; // Track current message index in example
    let totalExampleStates = 0; // Total number of states in current example

    // Enhanced replay state (for new replay endpoint)
    let replayStates = []; // Full replay states from backend
    let currentStateIndex = 0; // Current position in replay
    let isAutoPlaying = false; // Whether auto-advance is active
    let playbackSpeed = 1; // Playback speed multiplier (0.5, 1, 1.5, 2)
    let autoPlayTimer = null; // Timer for auto-advance
    let replayConfig = null; // Configuration from replay endpoint
    let useTypewriterEffect = true; // Whether to use typewriter for AI messages

    // Typewriter effect state
    let typingMessages = new Set(); // Track which messages are currently typing

    // SSE Streaming state
    let streamingMessage = ''; // Current streaming message content
    let currentTool = null; // Current tool being executed (name and status)
    let isStreaming = false; // Whether we're in streaming mode

    // Provider results bottom bar state
    let latestProviderResults = null; // Most recent provider search results
    let selectedProvider = null; // Currently selected provider for detail view
    let detailPanelHeight = 280; // Height of detail panel in pixels
    let isDetailPanelOpen = false; // Whether detail panel is visible
    let isResizing = false; // Whether user is resizing the panel

    // Debug mode for logging
    const DEBUG_MODE = true;

    // Enhanced attachment handling
    let messageAttachments = new Map(); // Map message IDs to their attachments
    let selectedAddresses = new Map(); // Latest explicitly confirmed address for each trip role.
    $: addressCardsByMessage = buildAddressCards(messages, messageAttachments);
    let tripFormOpen = false;
    let tripPickup = '';
    let tripDestination = '';
    let resolvingPickup = false;
    let resolvingDestination = false;
    let answerDraft = { id: null, age: null, residence: '', binary: {} };
    let submittedAnswers = new Map();
    $: latestAssistant = [...messages].reverse().find(message => message.role === 'ai');
    $: activeAnswerGroup = !isViewingExample && latestAssistant
      ? safeParseAttachmentData((messageAttachments.get(latestAssistant.id) || []).find(item => item.type === 'rider_answer_group')?.data)
      : null;
    $: composerNeedsForm = tripFormOpen || Boolean(activeAnswerGroup && !submittedAnswers.has(activeAnswerGroup.id));

    async function openTripForm() {
      resolvingPickup = false;
      resolvingDestination = false;
      tripFormOpen = true;
      await tick();
      document.getElementById('trip-pickup')?.focus();
    }

    async function submitTripLocations() {
      const pickup = tripPickup.trim();
      const destination = tripDestination.trim();
      if (!pickup || !destination || resolvingPickup || resolvingDestination) return;
      const cid = conversationId;
      if (await handleSubmit(`I need a ride from ${pickup} to ${destination}.`, { tripLocations: { pickup, destination } }, $riderLanguage === 'en' ? '' : `${$t("Pickup")}: ${pickup}\n${$t("Destination")}: ${destination}`) &&
          cid === conversationId) {
        selectedAddresses = new Map();
        tripFormOpen = false;
        tripPickup = '';
        tripDestination = '';
      }
    }

    function updateAnswerDraft(id, change) {
      if (answerDraft.id !== id) answerDraft = { id, age: null, residence: '', binary: {} };
      answerDraft = { ...answerDraft, ...change };
    }

    function questionLabel(question, language, translate) {
      const label = translate(question.question);
      if (label !== question.question) return label;
      const time = /^What does (.+) mean for your trip\?$/.exec(question.question);
      if (time) return translate('What does {value} mean for your trip?').replace('{value}', () => time[1]);
      return question.localizedLanguage === language ? question.localizedQuestion || label : label;
    }

    function missingAnswers(group, questions, draft) {
      const missing = [];
      if (group.age && !draft?.age) missing.push('Choose an age range.');
      if (group.residence && !draft?.residence.trim()) missing.push('Enter your city of residence.');
      for (const question of questions) {
        if (!draft?.binary[question.id]) missing.push($riderLanguage === 'en' ? `Answer “${question.question}”` : 'Please answer the remaining question.');
      }
      return missing;
    }

    async function submitAnswers(group, questions, ageOptions) {
      if (activeAnswerGroup?.id !== group.id || submittedAnswers.has(group.id) ||
          answerDraft.id !== group.id || missingAnswers(group, questions, answerDraft).length) return;
      const draft = answerDraft;
      const cid = conversationId;
      const residence = draft.residence.trim();
      const summary = [
        ...(group.age ? [`${$t("Age range")}: ${$t(ageOptions.find(option => option.id === draft.age)?.label)}`] : []),
        ...(group.residence ? [`${$t("City of residence")}: ${residence}`] : []),
        ...questions.map(question => `${questionLabel(question, $riderLanguage, $t)} ${$t(draft.binary[question.id].label)}`),
      ].join('\n');
      const binary = questions.map(question => ({ question_id: question.id, answer: draft.binary[question.id].value }));
      const sent = await handleSubmit(summary, { riderAnswers: {
        group_id: group.id, age: group.age ? draft.age : undefined,
        residence: group.residence ? residence : undefined, binary,
      } });
      if (sent && cid === conversationId) {
        submittedAnswers = new Map(submittedAnswers).set(group.id, draft);
        answerDraft = { id: null, age: null, residence: '', binary: {} };
      }
    }

    // Service zone state management
    let visibleProviderZones = new Set(); // Track which provider zones are visible
    let loadingProviderZones = new Set(); // Track which provider zones are loading

    // Debug logging function
    function debugLogChatResponse(fullResponse, timestamp = new Date().toISOString()) {
        if (!DEBUG_MODE) return;

        console.group(`🔍 CHAT RESPONSE DEBUG - ${timestamp}`);
        console.log('📦 Full Response Object:', fullResponse);

        if (fullResponse.messages) {
            console.log('💬 Messages:', fullResponse.messages);
            console.log('📊 Message Count:', fullResponse.messages.length);
        }

        if (fullResponse.attachments) {
            console.log('📎 Attachments:', fullResponse.attachments);
            console.log('📊 Attachment Count:', fullResponse.attachments.length);

            fullResponse.attachments.forEach((attachment, index) => {
                console.log(`📌 Attachment ${index + 1}:`, {
                    type: attachment.type,
                    dataKeys: Object.keys(attachment.data || {}),
                    metadata: attachment.metadata
                });
            });
        } else {
            console.log('📎 No attachments in response');
        }

        console.log('🗃️ Current Message Attachments Map:');
        console.log('Message Attachments Map Size:', messageAttachments.size);
        console.log('All Message IDs:', messages.map(m => m.id));
        console.log('Messages with Attachments:', Array.from(messageAttachments.keys()));
        console.groupEnd();

        console.groupEnd();
    }

    function getRecordingMimeType() {
      if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
        return '';
      }
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus'
      ];
      return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
    }

    function getRecordingExtension(mimeType) {
      if (mimeType.includes('mp4')) return 'mp4';
      if (mimeType.includes('ogg')) return 'ogg';
      return 'webm';
    }

    function appendTranscribedText(text) {
      const cleanText = text.trim();
      if (!cleanText) return;
      userInput = userInput.trim()
        ? `${userInput.trim()} ${cleanText}`
        : cleanText;
    }

    function cleanupRecording() {
      if (recordingStream) {
        recordingStream.getTracks().forEach((track) => track.stop());
      }
      recordingStream = null;
      mediaRecorder = null;
      audioChunks = [];
      isRecording = false;
    }

    async function startRecording() {
      if (isRecording || isTranscribing) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        error = 'Voice input is not supported in this browser.';
        return;
      }

      try {
        error = null;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = getRecordingMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        recordingStream = stream;
        mediaRecorder = recorder;
        audioChunks = [];

        recorder.ondataavailable = (event) => {
          if (event.data?.size > 0) {
            audioChunks = [...audioChunks, event.data];
          }
        };

        recorder.onerror = () => {
          error = 'Recording failed. Please try again.';
          cleanupRecording();
        };

        recorder.onstop = async () => {
          const chunks = audioChunks;
          const recordedType = recorder.mimeType || mimeType || 'audio/webm';
          cleanupRecording();

          if (!chunks.length) {
            error = 'No audio was recorded. Please try again.';
            return;
          }

          isTranscribing = true;
          try {
            const blob = new Blob(chunks, { type: recordedType });
            const filename = `voice-input-${Date.now()}.${getRecordingExtension(recordedType)}`;
            const { data, error: transcriptionError } = await transcribeAudio(blob, filename);
            if (transcriptionError) throw transcriptionError;
            appendTranscribedText(data?.text || '');
          } catch (e) {
            error = e?.message || 'Voice transcription failed. Please try again.';
          } finally {
            isTranscribing = false;
          }
        };

        recorder.start();
        isRecording = true;
      } catch (e) {
        cleanupRecording();
        if (e?.name === 'NotAllowedError') {
          error = 'Microphone access was blocked. Allow microphone access to use voice input.';
        } else {
          error = e?.message || 'Could not start voice recording.';
        }
      }
    }

    function stopRecording() {
      if (!mediaRecorder) {
        cleanupRecording();
        return;
      }

      if (mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      } else {
        cleanupRecording();
      }
    }

    function toggleRecording() {
      if (isRecording) {
        stopRecording();
      } else {
        startRecording();
      }
    }

    function debugLogFullChatHistory() {
        if (!DEBUG_MODE) return;

        console.group('📚 COMPLETE CHAT HISTORY');

        // Log all messages with their attachments
        const chatHistory = messages.map(msg => ({
            message: msg,
            attachments: messageAttachments.get(msg.id) || [],
            hasAttachments: messageAttachments.has(msg.id)
        }));

        console.log('Complete Chat Log:', chatHistory);

        // Log attachment summary
        const totalAttachments = Array.from(messageAttachments.values())
            .reduce((total, attachments) => total + attachments.length, 0);

        console.log('📊 Summary:', {
            totalMessages: messages.length,
            messagesWithAttachments: messageAttachments.size,
            totalAttachments: totalAttachments,
            attachmentTypes: Array.from(messageAttachments.values())
                .flat()
                .map(att => att.type)
                .filter((type, index, arr) => arr.indexOf(type) === index)
        });

        console.groupEnd();
    }

    // Attachment helper functions
    function hasAttachments(messageId) {
        return messageAttachments.has(messageId) && messageAttachments.get(messageId).length > 0;
    }

    function getAttachmentCount(messageId) {
        const attachments = messageAttachments.get(messageId);
        return attachments ? attachments.length : 0;
    }

    function getAttachmentTypes(messageId) {
        const attachments = messageAttachments.get(messageId);
        return attachments ? attachments.map(att => att.type) : [];
    }

    function getAttachmentToolName(attachment) {
        const metadata = safeParseAttachmentData(attachment?.metadata);
        return metadata && typeof metadata === 'object' ? metadata.tool_name : null;
    }

    function findProviderResultsAttachment(attachments) {
        if (!Array.isArray(attachments)) return null;

        return attachments.find(att => {
            if (att.type !== 'provider_search') return false;
            const toolName = getAttachmentToolName(att);
            const data = safeParseAttachmentData(att.data);
            // The server stopped ranking providers by eligibility, so a find_providers result is
            // now a candidate list with no `data` array and nothing to render. The cards come from
            // assess_eligibility, which is where the assistant's verdicts land.
            if (!data || !Array.isArray(data.data)) return false;
            if (toolName === 'check_trip_coverage') return false;
            if (toolName === 'assess_eligibility' || toolName === 'find_providers') {
                return !data.status || data.status === 'complete';
            }
            return !toolName && data.status === 'complete';
        }) || null;
    }

    function findProviderSearchProgressAttachment(attachments) {
        if (!Array.isArray(attachments)) return null;

        return attachments.find(att => {
            if (att.type !== 'provider_search') return false;
            const status = safeParseAttachmentData(att.data)?.status;
            return ['covered', 'not_covered', 'clarification_required'].includes(status);
        }) || null;
    }

    function getProviderSearchProgress(messageId) {
        const attachments = getMessageAttachments(messageId);
        const progressAttachment = findProviderSearchProgressAttachment(attachments);
        const data = safeParseAttachmentData(progressAttachment?.data);
        if (!data || typeof data !== 'object') return null;

        const sourceAddress = data.source_address || data.resolved_source || data.requested_source || '';
        const destinationAddress = data.destination_address || data.resolved_destination || data.requested_destination || '';

        if (data.status === 'covered') {
            return {
                state: 'in_progress',
                title: 'Provider search in progress',
                badge: 'Waiting for details',
                detail: 'Coverage check passed. Add the requested trip details to continue the provider search.',
                sourceAddress,
                destinationAddress
            };
        }

        if (data.status === 'clarification_required') {
            return {
                state: 'paused',
                title: 'Provider search needs confirmation',
                badge: 'Action required',
                detail: data.reason_code === 'location_city_mismatch'
                    ? 'Confirm the corrected location before the provider search can continue.'
                    : 'Confirm the requested information before the provider search can continue.',
                sourceAddress,
                destinationAddress
            };
        }

        if (data.status === 'not_covered') {
            return {
                state: 'stopped',
                title: 'Provider search stopped',
                badge: 'No coverage',
                detail: 'No matching provider service area covers both locations. Changing the trip time will not resolve this.',
                sourceAddress,
                destinationAddress
            };
        }

        return null;
    }

    function hasPublicTransitResult(publicTransit) {
        if (!publicTransit) return false;
        if (typeof publicTransit === 'string') return publicTransit.trim().length > 0;
        if (typeof publicTransit !== 'object') return false;
        return Boolean(
            publicTransit.overview_polyline ||
            publicTransit.polyline ||
            publicTransit.journey_description ||
            publicTransit.summary ||
            publicTransit.duration_text ||
            publicTransit.google_maps_url ||
            (Array.isArray(publicTransit.steps) && publicTransit.steps.length > 0) ||
            (Array.isArray(publicTransit.routes) && publicTransit.routes.length > 0)
        );
    }

    function getProviderId(provider) {
        if (!provider) return null;
        const id = provider.provider_id ?? provider.id;
        return id === undefined || id === null ? null : String(id);
    }

    /** Which message's trip strip most recently showed "Copied". */
    let copiedTripFor = null;

    function tripDateLabel(trip, language) {
        if (language === 'en' || !/^\d{4}-\d{2}-\d{2}$/.test(trip.date || '')) return trip.dateDisplay;
        const date = new Date(trip.date + 'T12:00:00Z');
        if (!Number.isFinite(date.getTime())) return trip.dateDisplay;
        return new Intl.DateTimeFormat(language, { calendar: 'gregory', dateStyle: 'full', timeZone: 'UTC' }).format(date);
    }

    async function copyTripDetails(trip, messageId) {
        const when = trip.arriveBy ? `arriving by ${trip.time}` : `pickup at ${trip.time}`;
        const leg = trip.tripType === 'round_trip' ? `round trip, returning at ${trip.returnTime}` : 'one way';
        try {
            await navigator.clipboard.writeText(
                $riderLanguage === 'en' ? `${trip.dateDisplay}, ${when}, from ${trip.origin} to ${trip.destination}, ${leg}.` :
                  [tripDateLabel(trip, $riderLanguage), `${$t(trip.arriveBy ? 'Arrival time' : 'Pickup time')}: ${trip.time}`,
                    `${$t('Pickup')}: ${trip.origin}`, `${$t('Destination')}: ${trip.destination}`,
                    trip.tripType === 'round_trip' ? $t('round trip, back at {value}').replace('{value}', () => trip.returnTime) : $t('one way')].join('\n')
            );
            copiedTripFor = messageId;
            setTimeout(() => { if (copiedTripFor === messageId) copiedTripFor = null; }, 2000);
        } catch {
            copiedTripFor = null;
        }
    }

    /**
     * Results are only worth embedding once the assistant has everything it needs to decide who the
     * rider can actually call.
     *
     * The assistant grades every candidate on the first search, so a trip where age is still unknown
     * came back as six cards all saying "Confirm eligibility", stacked under a paragraph asking how
     * old the rider is. Six unusable cards is not an answer, it is a wall to scroll past before
     * reaching the question. `next_question` is the server's own signal that a rider fact is still
     * outstanding — it goes null once the rider answers or declines — so the cards wait for it.
     *
     * But waiting on that signal alone withheld the cards forever: there is nearly always one more
     * provider whose rule turns on a fact the rider has not volunteered (ADA paratransit eligibility, most
     * often), so a rider who had already been told "Mobility Matters is the one you qualify for"
     * still got no card for it. A provider the assistant has actually cleared is an answer, whatever
     * remains unresolved elsewhere — so either an eligible provider or an exhausted question is
     * enough.
     */
    function resultsAreSettled(data) {
        if (!data) return false;
        const eligible = Array.isArray(data.data) ? data.data.length : 0;
        return eligible > 0 || !data.next_question;
    }

    /**
     * The one message that embeds the results: the newest whose results are settled.
     *
     * Every assistant turn that reassesses eligibility carries its own copy of the providers, so
     * without this the same six cards pile up down the thread, each set slightly staler than the
     * last. The rider gets one set, in the most recent answer.
     */
    $: resultsMessageId = (() => {
        const attachmentsById = messageAttachments;
        for (let index = messages.length - 1; index >= 0; index -= 1) {
            const message = messages[index];
            if (message?.role !== 'ai' || !message.id) continue;
            const attachment = findProviderResultsAttachment(attachmentsById.get(message.id));
            if (!attachment) continue;
            if (resultsAreSettled(safeParseAttachmentData(attachment.data))) return message.id;
        }
        return null;
    })();

    /**
     * Split an assistant reply into paragraphs, placing each provider's card directly beneath the
     * paragraph that first names it.
     *
     * The provider details used to live in a separate panel, which meant reading a sentence about
     * Mobility Matters and then hunting for the matching card elsewhere. Here the phone number and
     * booking deadline arrive attached to the sentence that raised them.
     *
     * Any provider the prose never names still gets a card at the end: a provider whose eligibility
     * is unconfirmed must never be droppable by an omission in the wording.
     */
    function buildMessageSegments(messageId, content) {
        const text = String(content || '');
        // Still gathering facts, or superseded by a newer answer: the prose stands on its own.
        if (messageId !== resultsMessageId) return [{ kind: 'markdown', text }];

        const attachments = messageAttachments.get(messageId);
        const providerAttachment = attachments ? findProviderResultsAttachment(attachments) : null;
        const data = providerAttachment ? safeParseAttachmentData(providerAttachment.data) : null;

        if (!data) return [{ kind: 'markdown', text }];

        const candidates = [
            ...(Array.isArray(data.data) ? data.data : []).map((provider) => ({ provider, qualified: true })),
            ...(Array.isArray(data.verification_required) ? data.verification_required : [])
                .map((provider) => ({ provider, qualified: false }))
        ].filter((entry) => entry.provider?.provider_name);

        const transit = hasPublicTransitResult(data.public_transit) ? data.public_transit : null;
        if (candidates.length === 0 && !transit) return [{ kind: 'markdown', text }];

        const trip = {
            origin: typeof data.source_address === 'string' ? data.source_address : null,
            destination: typeof data.destination_address === 'string' ? data.destination_address : null,
            date: data.travel_date,
            time: data.departure_time,
            dateDisplay: data.travel_date_display,
            arriveBy: data.outbound_time_intent === 'arrive_by',
            tripType: typeof data.trip_type === 'string' ? data.trip_type : null,
            returnTime: typeof data.return_time === 'string' ? data.return_time : null
        };

        // The trip strip is only worth showing once every field a dispatcher asks for is known —
        // it exists so the rider can read the trip down the phone, not as a running scratchpad.
        const tripFullySpecified = Boolean(
            data.status === 'complete' && trip.origin && trip.destination &&
            trip.dateDisplay && trip.time && trip.tripType &&
            (trip.tripType !== 'round_trip' || trip.returnTime)
        );

        // Markdown emphasis and punctuation sit around names, so compare on letters and digits
        // alone. The parenthetical form is also matched bare: the model writes both
        // "Senior Express Van (San Ramon)" and "the Senior Express Van in San Ramon".
        const flatten = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
        const aliasesFor = (name) => {
            const aliases = [name, riderProgramName(name)];
            const withoutParens = name.replace(/\s*\([^)]*\)/g, '').trim();
            if (withoutParens && withoutParens !== name) aliases.push(withoutParens);
            return aliases.map(flatten).filter((alias) => alias.length >= 5);
        };

        const paragraphs = text.split(/\n\s*\n/);
        const segments = [];
        const placed = new Set();
        let transitPlaced = false;

        // The strip goes in directly above the first card, so the trip details and the numbers to
        // read them to stay together.
        const openCards = () => {
            if (tripFullySpecified && !segments.some((segment) => segment.kind === 'trip')) {
                segments.push({ kind: 'trip', trip });
            }
        };

        paragraphs.forEach((paragraph) => {
            if (paragraph.trim()) segments.push({ kind: 'markdown', text: paragraph });
            const haystack = flatten(paragraph);
            // Order cards by where the name appears, so they follow the reading order.
            const mentioned = candidates
                .filter((entry) => !placed.has(entry.provider.provider_name))
                .map((entry) => {
                    const at = aliasesFor(entry.provider.provider_name)
                        .map((alias) => haystack.indexOf(alias))
                        .filter((position) => position >= 0)
                        .sort((a, b) => a - b)[0];
                    return { entry, at: at ?? -1 };
                })
                .filter((match) => match.at >= 0)
                .sort((a, b) => a.at - b.at);

            for (const match of mentioned) {
                placed.add(match.entry.provider.provider_name);
                openCards();
                segments.push({ kind: 'provider', ...match.entry, trip });
            }

            // Matched on the raw text, not the flattened form: "paratransit" is not transit, and
            // only a word boundary tells them apart.
            if (transit && !transitPlaced && /\b(transit|bart|bus|train|light rail|ferry)\b/i.test(paragraph)) {
                transitPlaced = true;
                openCards();
                segments.push({ kind: 'transit', transit });
            }
        });

        const unmentioned = candidates.filter((entry) => !placed.has(entry.provider.provider_name));
        for (const entry of unmentioned) {
            openCards();
            segments.push({ kind: 'provider', ...entry, trip });
        }
        if (transit && !transitPlaced) segments.push({ kind: 'transit', transit });

        return segments;
    }


    /**
     * Feedback prompt state.
     *
     * The prompt follows the assistant's newest set of provider recommendations, because that is the
     * moment a tester can tell whether OPTIMAT got the answer right. It is offered once per
     * conversation: submitting or dismissing closes it, and starting a new chat opens it again.
     */
    let feedbackClosed = false;
    /** Message the tester already gave feedback on; the thanks note stays with it. */
    let feedbackSubmittedFor = null;

    /**
     * The message the prompt sits under: the one carrying the recommendations.
     *
     * Asking for feedback while the assistant is still collecting facts would be asking the tester
     * to judge an answer they have not been given, so this follows the cards.
     */
    $: feedbackAnchorMessageId = feedbackClosed || isViewingExample ? null : resultsMessageId;

    // Once feedback is in, the bubble stays where it was answered rather than chasing later
    // recommendations — the tester has had their say for this conversation.
    $: feedbackMessageId = feedbackSubmittedFor ?? feedbackAnchorMessageId;

    /** The conversation as it currently reads, stored alongside a feedback comment. */
    function getFeedbackTranscript() {
        return messages
            .filter((message) => typeof message?.content === 'string' && message.content.trim() !== '')
            .map((message) => ({
                role: normalizeChatRole(message.role),
                content: message.content,
                created_at: message.created_at || undefined
            }));
    }

    /** Which providers were on screen when the tester spoke up — the thing they are reacting to. */
    function getFeedbackContext(messageId) {
        const attachment = findProviderResultsAttachment(getMessageAttachments(messageId));
        const data = attachment ? safeParseAttachmentData(attachment.data) : null;
        return {
            source_address: data?.source_address ?? null,
            destination_address: data?.destination_address ?? null,
            providers_shown: Array.isArray(data?.data)
                ? data.data.map((provider) => provider?.provider_name).filter(Boolean)
                : []
        };
    }

    // Provider bar functions
    function updateLatestProviderResults(attachments) {
        if (!attachments) return;
        const providerAttachment = findProviderResultsAttachment(attachments);
        if (providerAttachment && providerAttachment.data) {
            let data = providerAttachment.data;
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch (e) { return; }
            }
            const providers = Array.isArray(data?.data) ? data.data : [];
            latestProviderResults = {
                providers: providers,
                sourceAddress: data.source_address,
                destinationAddress: data.destination_address,
                publicTransit: data.public_transit
            };
            emitProvidersFound(data);
            // Auto-open detail panel if we have results
            if (providers.length > 0 && !isDetailPanelOpen) {
                selectedProvider = providers[0];
                isDetailPanelOpen = true;
                // Auto-show first provider's zone
                showProviderZoneOnMap(providers[0]);
            }
        }
    }

    function selectProvider(provider) {
        selectedProvider = provider;
        isDetailPanelOpen = true;
        showProviderZoneOnMap(provider);
    }

    function showProviderZoneOnMap(provider) {
        if (!provider) return;
        const providerId = provider.provider_id || provider.id;
        // Hide all other zones first
        serviceZoneManager.clearAllServiceZones();
        visibleProviderZones.clear();
        visibleProviderZones = new Set(visibleProviderZones);

        // Show this provider's zone
        if (provider.service_zone) {
            try {
                const geoJson = typeof provider.service_zone === 'string'
                    ? JSON.parse(provider.service_zone)
                    : provider.service_zone;

                serviceZoneManager.addServiceZone({
                    type: 'provider',
                    geoJson: geoJson,
                    label: provider.provider_name,
                    description: `${provider.provider_name} service area`,
                    metadata: { providerId: providerId, provider: provider },
                    config: { color: '#8b5cf6', fillOpacity: 0.15 }
                }, false);

                visibleProviderZones.add(providerId);
                visibleProviderZones = new Set(visibleProviderZones);
            } catch (e) {
                console.error('Error parsing provider service zone:', e);
            }
        }
    }

    function closeDetailPanel() {
        isDetailPanelOpen = false;
        selectedProvider = null;
        // Clear service zones when closing
        serviceZoneManager.clearAllServiceZones();
        visibleProviderZones.clear();
        visibleProviderZones = new Set(visibleProviderZones);
    }

    function startResize(e) {
        isResizing = true;
        const startY = e.clientY;
        const startHeight = detailPanelHeight;

        function onMouseMove(e) {
            const delta = startY - e.clientY;
            detailPanelHeight = Math.max(150, Math.min(500, startHeight + delta));
        }

        function onMouseUp() {
            isResizing = false;
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        }

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
    }

    function getProviderTypeIcon(type) {
        if (type?.includes('paratransit') || type?.includes('ADA')) return '♿';
        if (type?.includes('fix') || type?.includes('fixed')) return '🚌';
        if (type?.includes('dial') || type?.includes('demand')) return '📞';
        return '🚐';
    }

    function getProviderTypeColor(type) {
        if (type?.includes('paratransit') || type?.includes('ADA')) return 'bg-purple-100 text-purple-700 border-purple-200';
        if (type?.includes('fix') || type?.includes('fixed')) return 'bg-blue-100 text-blue-700 border-blue-200';
        if (type?.includes('dial') || type?.includes('demand')) return 'bg-green-100 text-green-700 border-green-200';
        return 'bg-gray-100 text-gray-900 border-gray-200';
    }

    // Service zone management functions
    async function toggleProviderServiceZone(providerId, providerName, provider) {
        const isVisible = visibleProviderZones.has(providerId);

        if (isVisible) {
            // Hide the zone
            serviceZoneManager.removeServiceZonesByProvider(providerId);
            visibleProviderZones.delete(providerId);
            visibleProviderZones = new Set(visibleProviderZones); // Trigger reactivity
        } else {
            // Show the zone
            loadingProviderZones.add(providerId);
            loadingProviderZones = new Set(loadingProviderZones); // Trigger reactivity

            try {
                // Use the service zone data if available from provider
                if (provider.service_zone) {
                    const zoneData = {
                        type: 'provider',
                        geoJson: typeof provider.service_zone === 'string'
                            ? JSON.parse(provider.service_zone)
                            : provider.service_zone,
                        label: providerName,
                        description: `${providerName} service area`,
                        metadata: {
                            providerId: providerId,
                            provider: provider
                        }
                    };

                    const zoneId = serviceZoneManager.addServiceZone(zoneData, false);
                    if (zoneId) {
                        visibleProviderZones.add(providerId);
                        // Focus on this specific provider's zone
                        serviceZoneManager.focusOnServiceZone(zoneId);
                    }
                } else {
                    // Fallback: try to fetch from API if no service zone data
                    const { data: zoneData, error: zoneError } = await getProviderServiceZone(providerId);

                    if (!zoneError && zoneData && zoneData.has_service_zone && zoneData.raw_data) {
                        const serviceZoneData = {
                            type: 'provider',
                            geoJson: zoneData.raw_data,
                            label: providerName,
                            description: `${providerName} service area`,
                            metadata: {
                                providerId: providerId,
                                provider: provider
                            }
                        };

                        const zoneId = serviceZoneManager.addServiceZone(serviceZoneData, false);
                        if (zoneId) {
                            visibleProviderZones.add(providerId);
                            // Focus on this specific provider's zone
                            serviceZoneManager.focusOnServiceZone(zoneId);
                        }
                    }
                }
            } catch (error) {
                console.error('Error loading service zone:', error);
            } finally {
                loadingProviderZones.delete(providerId);
                loadingProviderZones = new Set(loadingProviderZones); // Trigger reactivity
            }
        }

        visibleProviderZones = new Set(visibleProviderZones); // Trigger reactivity
    }

    function isProviderZoneVisible(providerId) {
        return visibleProviderZones.has(providerId);
    }

    function isProviderZoneLoading(providerId) {
        return loadingProviderZones.has(providerId);
    }

    function getAddressSummary(messageId) {
        const attachments = messageAttachments.get(messageId);
        if (!attachments) return null;

        const addressAttachment = attachments.find(att => att.type === 'address_search');
        if (!addressAttachment || !addressAttachment.data) return null;

        const data = safeParseAttachmentData(addressAttachment.data) || {};
        const places = data.places || [];
        if (places.length === 0) return null;

        const firstPlace = places[0] || {};
        const address = firstPlace.formattedAddress || firstPlace.address || null;
        const name = firstPlace.displayName?.text || firstPlace.name || null;
        if (!address) return null;

        return {
            address,
            name
        };
    }

    function handleMessageClick(messageId) {
        const attachments = messageAttachments.get(messageId);
        if (!attachments || attachments.length === 0) return;

        // Check if this message is recent for filtering purposes
        const messageIndex = messages.findIndex(m => m.id === messageId);
        const isRecentMessage = messageIndex >= messages.length - 3;

        if (!isViewingExample) {
            // Handle provider attachments - always allow (original behavior)
            const providerAttachment = findProviderResultsAttachment(attachments);
            if (providerAttachment && providerAttachment.data) {
                // Normalize provider payload (may arrive as JSON string or nested data)
                let providerPayload = providerAttachment.data;
                if (typeof providerPayload === 'string') {
                    try {
                        providerPayload = JSON.parse(providerPayload);
                    } catch (e) {
                        console.warn('Failed to parse provider attachment payload', e);
                        providerPayload = null;
                    }
                }
                if (providerPayload && providerPayload.data && !Array.isArray(providerPayload.data) && Array.isArray(providerPayload.data.data)) {
                    providerPayload = { ...providerPayload, data: providerPayload.data.data };
                }
                if (!providerPayload) return;

                // Normalize coordinates to the shape expected by the map view.
                const origin =
                    providerPayload.origin ||
                    (providerPayload.source_coordinates?.lat !== undefined && providerPayload.source_coordinates?.lng !== undefined
                        ? { lat: providerPayload.source_coordinates.lat, lon: providerPayload.source_coordinates.lng }
                        : null);
                const destination =
                    providerPayload.destination ||
                    (providerPayload.destination_coordinates?.lat !== undefined && providerPayload.destination_coordinates?.lng !== undefined
                        ? { lat: providerPayload.destination_coordinates.lat, lon: providerPayload.destination_coordinates.lng }
                        : null);

                // Clear existing service zones when showing new provider results
                serviceZoneManager.clearAllServiceZones();
                visibleProviderZones.clear();
                loadingProviderZones.clear();

                // Process provider data and add to service zone manager
                const providerData = { ...providerPayload, origin, destination };
                if (Array.isArray(providerData.data) && providerData.data.length > 0) {
                    // Add all provider service zones to the manager (but don't focus yet)
                    serviceZoneManager.addProviderServiceZones(providerData.data, false);
                }

                // Show provider data in the parent results panel.
                emitProvidersFound(providerData);
            }

            // Handle address attachments - only for recent messages to show location on map
            const addressAttachment = attachments.find(att => att.type === 'address_search');
            if (addressAttachment && addressAttachment.data && isRecentMessage) {
                const data = safeParseAttachmentData(addressAttachment.data) || {};
                const places = data.places || [];
                if (places.length > 0) {
                    const firstPlace = places[0];
                    const address = firstPlace.formattedAddress || firstPlace.address;

                    // Emit address found event to show on map
                    if (address) {
                        dispatch('addressFound', {
                            address: address,
                            messageRole: 'attachment_click',
                            placeName: firstPlace.displayName?.text || firstPlace.name || null
                        });
                    }
                }
            }
        }
    }

    async function checkServerHealth() {
      try {
        serverOnline = await checkChatHealth();
        if (!serverOnline) {
          error = "Chat server is currently offline.";
        }
      } catch (e) {
        serverOnline = false;
        error = "Failed to connect to the chat server.";
      }
    }

    async function initializeNewConversation() {
      initializing = true;
      error = null;
      try {
        const { data: newConversation, error: apiError } = await createConversation("New Chat via Frontend");

        if (apiError) {
          throw apiError;
        }

        if (newConversation && newConversation.id) {
          conversationId = newConversation.id;
          console.log("Conversation initialized with ID:", conversationId);
          return true;
        } else {
          throw new Error("Failed to retrieve conversation ID from server.");
        }
      } catch (e) {
        error = `Error initializing conversation: ${e.message}`;
        console.error(error);
        return false;
      } finally {
        initializing = false;
        await tick();
        focusComposerIfAppropriate();
      }
    }

    function focusComposerIfAppropriate() {
      if (!messageInputElement || typeof document === 'undefined' || !shouldRestoreComposerFocus) return;
      const activeElement = document.activeElement;
      const canRestoreFocus =
        !activeElement ||
        activeElement === document.body ||
        activeElement === messageInputElement ||
        activeElement === sendButtonElement;
      if (canRestoreFocus) {
        messageInputElement.focus({ preventScroll: true });
      }
    }

    function trackIntentionalFocusTarget(event) {
      if (!composerElement || !(event.target instanceof Node)) return;
      shouldRestoreComposerFocus = composerElement.contains(event.target);
    }

    function localizedError(message, language, translate) {
      const result = translate(message);
      if (language === 'en' || result !== message) return result;
      return translate('Please try again.');
    }

    function cancelActiveRequest() {
      if (!activeChatController) return;
      statusMessage = 'Response stopped. You can edit or send another message.';
      activeChatController.abort();
    }

    onMount(() => {
      checkServerHealth().then(() => {
        if (serverOnline) {
          initializeNewConversation();
        }
      });
      const interval = setInterval(checkServerHealth, 30000);

      // Add keyboard shortcut for debug logging
      const handleKeydown = (e) => {
        if (e.ctrlKey && e.shiftKey && e.key === 'D') {
          e.preventDefault();
          debugLogFullChatHistory();
        }
      };

      window.addEventListener('keydown', handleKeydown);
      document.addEventListener('pointerdown', trackIntentionalFocusTarget, true);
      document.addEventListener('focusin', trackIntentionalFocusTarget, true);

      return () => {
        clearInterval(interval);
        window.removeEventListener('keydown', handleKeydown);
        document.removeEventListener('pointerdown', trackIntentionalFocusTarget, true);
        document.removeEventListener('focusin', trackIntentionalFocusTarget, true);
        cleanupRecording();
        activeChatController?.abort();
        activeChatController = null;
        // Clean up auto-play timer on component destroy
        if (autoPlayTimer) {
          clearInterval(autoPlayTimer);
          autoPlayTimer = null;
        }
      };
    });

    async function handleSubmit(confirmedChoice = null, fields = {}, displayText = '') {
      if (composerNeedsForm && typeof confirmedChoice !== 'string') return false;
      const content = typeof confirmedChoice === 'string' ? confirmedChoice : userInput;
      if (loading || !content.trim() || !serverOnline || initializing || !conversationId) {
        if (!conversationId && !initializing) {
            error = "Conversation not initialized. Please wait or refresh.";
        }
        return false;
      }

      loading = true;
      isStreaming = true;
      streamingMessage = '';
      currentTool = null;
      error = null;
      statusMessage = '';
      responseAnnouncement = '';
      const controller = new AbortController();
      activeChatController = controller;

      const replyLanguage = $riderLanguage;
      const translateAtSend = $t;
      const newMessage = {
        language: replyLanguage,
        role: 'human',
        content,
        displayText,
        id: `human-${Date.now()}`
      };
      messages = [...messages, newMessage];
      if (typeof confirmedChoice !== 'string') userInput = '';
      scrollToBottom(false, true);

      try {
        const { data: chatResponse, error: apiError } = await sendChatMessage(
          conversationId,
          newMessage.content,
          { signal: controller.signal, language: replyLanguage, timeoutMs: 45000, ...fields }
        );
        if (apiError) throw apiError;
        if (!chatResponse) throw new Error('The chat server returned no response.');
        // Add final message
        const responseContent = chatResponse?.message || chatResponse?.response || '';
        const pendingAttachments = Array.isArray(chatResponse?.attachments) ? chatResponse.attachments : [];

        // A turn that returns results but no prose still has to render its results.
        const hasProviderResults = Boolean(findProviderResultsAttachment(pendingAttachments));
        const displayContent = responseContent.trim()
          ? responseContent
          : hasProviderResults
            ? translateAtSend('Here are the results for this trip. The provider details are in the results panel.')
            : '';

        if (displayContent) {
          const finalMessage = {
            role: 'ai',
            language: replyLanguage,
            content: displayContent,
            id: `ai-${Date.now()}`
          };
          messages = [...messages, finalMessage];
          responseAnnouncement = pendingAttachments.some(attachment => attachment.type === 'trip_schedule')
            ? 'You can choose a travel date or time in the latest response.'
            : 'New response available in the conversation.';

          // Handle attachments
          if (pendingAttachments.length > 0) {
            messageAttachments.set(finalMessage.id, pendingAttachments);
            messageAttachments = messageAttachments;
          }
        }

        // Update the bottom provider bar and the results panel regardless of prose.
        if (pendingAttachments.length > 0) {
          updateLatestProviderResults(pendingAttachments);
        }

        if (!displayContent) {
          throw new Error('The chat server returned an empty response. Please try again.');
        }

        scrollToBottom();
        return true;

      } catch (e) {
        if (fields.riderAnswers || fields.tripLocations || fields.tripSchedule) messages = messages.filter(message => message !== newMessage);
        if (e?.name === 'AbortError' || controller.signal.aborted) {
          statusMessage = statusMessage || 'Response stopped.';
        } else {
          error = e.message;
          console.error('Chat error:', e);
        }
        return false;
      } finally {
        if (activeChatController === controller) activeChatController = null;
        loading = false;
        isStreaming = false;
        streamingMessage = '';
        currentTool = null;
        await tick();
        focusComposerIfAppropriate();
      }
    }


    // Export function to check server status
    export function getServerStatus() {
      return serverOnline;
    }

    // Export functions to control example playback
    export function pauseExamplePlayback() {
      if (isViewingExample && isLoadingExample) {
        examplePlaybackPaused = true;
        console.log('Example playback paused');
      }
    }

    export function resumeExamplePlayback() {
      if (isViewingExample && examplePlaybackPaused) {
        examplePlaybackPaused = false;
        console.log('Example playback resumed');
        // If we were in the middle of loading, continue from where we left off
        if (currentExampleIndex < totalExampleStates) {
          continueExamplePlayback();
        }
      }
    }

    async function continueExamplePlayback() {
      // Load next message from current index, processing system messages but not displaying them
      const conversationStates = currentExample?._conversationStates;
      if (!conversationStates || currentExampleIndex >= conversationStates.length) {
        isLoadingExample = false;
        return;
      }

      // Check if paused or not viewing example
      if (examplePlaybackPaused || !isViewingExample) {
        return;
      }

      // Process system messages and empty AI messages automatically without displaying them
      while (currentExampleIndex < conversationStates.length) {
        const stateSnapshot = conversationStates[currentExampleIndex];
        const message = stateSnapshot.message;
        const normalizedRole = normalizeChatRole(message.role);

        // Skip system messages and empty AI messages
        if (normalizedRole === 'system' ||
            (normalizedRole === 'ai' && (!message.content || message.content.trim() === ''))) {
          // Process message state but don't display the message
          await applyConversationState(stateSnapshot.state);
          currentExampleIndex++;
          continue; // Continue to next message automatically
        } else {
          // This is a user message or AI message with content - display it and stop
          const messageWithId = {
            ...message,
            role: normalizedRole,
            id: message.id || `example-${currentExampleIndex}-${Date.now()}`
          };
          messages = [...messages, messageWithId];

          // Apply the conversation state
          await applyConversationState(stateSnapshot.state);

          scrollToBottom();
          currentExampleIndex++;
          break; // Stop after displaying one user/AI message
        }
      }

      // Check if this was the last message
      if (currentExampleIndex >= conversationStates.length) {
        isLoadingExample = false;
        console.log('Finished loading example conversation with states:', currentExample);
      }
    }

    // Example viewing functionality with state reconstruction
    export async function loadExampleWithStates(conversationStates, example) {
      try {
        isViewingExample = true;
        isLoadingExample = true;
        examplePlaybackPaused = false;
        currentExample = { ...example, _conversationStates: conversationStates };
        currentExampleIndex = 0;
        totalExampleStates = conversationStates.length;

        // Reset conversation state and clear all messages
        conversationId = null;
        error = null;
        messages = []; // Clear all messages first
        messageAttachments = new Map();

        // Load the first message
        await continueExamplePlayback();

        // Set loading to false after first message loads
        isLoadingExample = false;

      } catch (error) {
        console.error('Error loading example conversation with states:', error);
        isLoadingExample = false;
        throw error;
      }
    }

    async function applyConversationState(state) {
      try {
        console.log('Applying conversation state:', state);

        // Handle providers state
        if (state.providers || state.origin || state.destination) {
          console.log('Applying provider state:', state);
          // Send the full state object with providers, origin, destination, etc.
          const providerData = {
            data: state.providers || [],
            source_address: state.source_address,
            destination_address: state.destination_address,
            origin: state.origin,
            destination: state.destination,
            public_transit: state.public_transit
          };
          emitProvidersFound(providerData);

          // For examples, we want providers to show immediately
          if (isViewingExample) {
            console.log('Example mode: Ensuring provider panel shows');
          }
        } else {
          console.log('No providers in state');
        }

        // Skip map updates during example playback to prevent map resetting
        if (!isViewingExample) {
          // Handle map geocoding if needed
          if (state.mapState?.pendingGeocode) {
            console.log('Applying map state:', state.mapState.pendingGeocode);
            // Trigger address geocoding for map updates
            dispatch('addressFound', {
              address: state.mapState.pendingGeocode.origin,
              messageRole: 'system'
            });

            // Small delay before destination
            setTimeout(() => {
              dispatch('addressFound', {
                address: state.mapState.pendingGeocode.destination,
                messageRole: 'system'
              });
            }, 500);
          }

          // Handle individual addresses
          if (state.addresses && state.addresses.length > 0) {
            console.log('Found addresses in state:', state.addresses);
            // Could emit address events for additional map updates if needed
          }
        }

      } catch (error) {
        console.error('Error applying conversation state:', error);
      }
    }

    // ============================================
    // Enhanced Replay Functions (new replay endpoint)
    // ============================================

    /**
     * Load example replay from the new /conversations/{id}/replay endpoint
     * @param {Object} replayData - The replay data from backend containing states and config
     */
    export async function loadExampleReplay(replayData) {
      try {
        console.log('Loading example replay:', replayData);

        // Stop any existing auto-play
        stopAutoPlay();

        // Reset state
        isViewingExample = true;
        isLoadingExample = true;
        messages = [];
        messageAttachments = new Map();
        replayStates = replayData.states || [];
        replayConfig = normalizeReplayConfig(replayData.config || replayData.replay_config || replayData.replayConfig);
        currentStateIndex = 0;
        currentExample = replayData.example || null;
        totalExampleStates = replayStates.length;

        // Apply config defaults
        useTypewriterEffect = replayConfig.typewriter_effect !== false;
        const baseDelayMs = replayConfig.delay_ms || 1500;

        // Clear conversation state
        conversationId = null;
        error = null;

        // Clear service zones and pings
        serviceZoneManager.clearAllServiceZones();
        visibleProviderZones.clear();
        loadingProviderZones.clear();

        // Apply first state if available
        if (replayStates.length > 0) {
          await applyReplayState(replayStates[0]);
          currentStateIndex = 1;
        }

        isLoadingExample = false;

        // Auto-start playback if configured
        if (replayConfig.auto_advance) {
          startAutoPlay(baseDelayMs);
        }

      } catch (err) {
        console.error('Error loading example replay:', err);
        error = `Failed to load example replay: ${err.message}`;
        isLoadingExample = false;
        throw err;
      }
    }

    /**
     * Apply a single replay state to the UI
     * @param {Object} state - The replay state containing message, ui_hints, providers, etc.
     */
    async function applyReplayState(state) {
      try {
        console.log('Applying replay state:', state);

        // Provider data first: the reply's inline cards are built from it, and the replay endpoint
        // sends providers in the state snapshot rather than as tool attachments.
        const snapshot = state.state_snapshot || state;
        const hintData = state.ui_hints?.new_data || {};
        const snapshotProviders = Array.isArray(snapshot.providers) ? snapshot.providers : [];
        const hintProviders = Array.isArray(hintData.providers) ? hintData.providers : [];
        const replayProviders = snapshotProviders.length > 0 ? snapshotProviders : hintProviders;

        // Add message to UI if present
        if (state.message) {
          const message = state.message;
          const normalizedRole = normalizeChatRole(message.role);
          const messageId = message.id || `replay-${currentStateIndex}-${Date.now()}`;

          // Only add non-system messages with content
          if (normalizedRole !== 'system' && message.content && message.content.trim() !== '') {
            const messageWithId = {
              ...message,
              role: normalizedRole,
              id: messageId,
              _useTypewriter: useTypewriterEffect && normalizedRole === 'ai'
            };
            messages = [...messages, messageWithId];

            // Attach tool results when replay data includes them. When it does not — the replay
            // endpoint stores providers in the state snapshot, not as attachments — synthesize the
            // search result so the reply renders its provider cards like a live turn.
            if (normalizedRole === 'ai' && Array.isArray(state.attachments) && state.attachments.length > 0) {
              messageAttachments.set(messageId, state.attachments);
              messageAttachments = messageAttachments;
            } else if (normalizedRole === 'ai' && replayProviders.length > 0) {
              messageAttachments.set(messageId, [{
                type: 'provider_search',
                metadata: { tool_name: 'find_providers' },
                data: {
                  status: 'complete',
                  data: replayProviders,
                  source_address: snapshot.source_address || hintData.source_address,
                  destination_address: snapshot.destination_address || hintData.destination_address,
                  public_transit: snapshot.public_transit || hintData.public_transit
                }
              }]);
              messageAttachments = messageAttachments;
            }
          }
        }

        // Apply UI hints
        if (state.ui_hints) {
          await applyUIHints(state.ui_hints);
        }

        // Apply provider data with full structure including coordinates.
        // Replay states often contain empty provider arrays before the tool result state;
        // don't emit those or the parent panel will show a false "No providers found".
        const shouldShowReplayProviders =
          replayProviders.length > 0 ||
          state.ui_hints?.show_providers ||
          Boolean(snapshot.origin || snapshot.destination || hintData.origin || hintData.destination);

        if (shouldShowReplayProviders) {
          console.log('Dispatching providers from replay state:', { snapshot, hintData });
          const providerData = {
            data: replayProviders,
            source_address: snapshot.source_address || hintData.source_address,
            destination_address: snapshot.destination_address || hintData.destination_address,
            origin: snapshot.origin || hintData.origin,
            destination: snapshot.destination || hintData.destination,
            public_transit: snapshot.public_transit || hintData.public_transit
          };
          emitProvidersFound(providerData);
        }

        // Apply service zones
        if (state.service_zones && Array.isArray(state.service_zones)) {
          for (const zone of state.service_zones) {
            if (zone.geoJson) {
              serviceZoneManager.addServiceZone({
                type: zone.type || 'provider',
                geoJson: zone.geoJson,
                label: zone.label || 'Service Zone',
                description: zone.description || '',
                metadata: zone.metadata || {},
                config: zone.config || {}
              }, false);
            }
          }
        }

        // Apply map pings
        if (state.pings && Array.isArray(state.pings)) {
          for (const ping of state.pings) {
            dispatch('addPing', ping);
          }
        }

        // Apply map action (pan, zoom, focus)
        if (state.map_action) {
          dispatch('mapAction', state.map_action);
        }

        scrollToBottom();

      } catch (err) {
        console.error('Error applying replay state:', err);
      }
    }

    /**
     * Apply UI hints from replay state
     * @param {Object} hints - UI hints object
     */
    async function applyUIHints(hints) {
      if (!hints) return;

      // Show providers panel
      if (hints.show_providers) {
        // Provider display is handled by the parent results panel callback.
        console.log('UI hint: show_providers');
      }

      // Focus map on area
      if (hints.map_action) {
        dispatch('mapAction', hints.map_action);
      }

      // Highlight specific elements
      if (hints.highlight_tool || hints.highlight) {
        console.log('UI hint: highlight', hints.highlight_tool || hints.highlight);
        // Could add visual highlights to specific UI elements
      }
    }

    // ============================================
    // Auto-Play Control Functions
    // ============================================

    /**
     * Start auto-advancing through replay states
     * @param {number} delayMs - Delay between states in milliseconds (before speed multiplier)
     */
    function startAutoPlay(delayMs = 1500) {
      if (isAutoPlaying) return;
      if (currentStateIndex >= replayStates.length) return;

      isAutoPlaying = true;
      const effectiveDelay = delayMs / playbackSpeed;

      autoPlayTimer = setInterval(async () => {
        if (!isAutoPlaying || currentStateIndex >= replayStates.length) {
          stopAutoPlay();
          return;
        }
        await advanceReplay();
      }, effectiveDelay);

      console.log(`Auto-play started with ${effectiveDelay}ms delay (speed: ${playbackSpeed}x)`);
    }

    /**
     * Stop auto-advancing through replay states
     */
    function stopAutoPlay() {
      if (autoPlayTimer) {
        clearInterval(autoPlayTimer);
        autoPlayTimer = null;
      }
      isAutoPlaying = false;
      console.log('Auto-play stopped');
    }

    /**
     * Advance to the next replay state
     */
    async function advanceReplay() {
      if (currentStateIndex >= replayStates.length) {
        stopAutoPlay();
        return;
      }

      const state = replayStates[currentStateIndex];
      await applyReplayState(state);
      currentStateIndex++;

      // Stop auto-play if we've reached the end
      if (currentStateIndex >= replayStates.length) {
        stopAutoPlay();
      }
    }

    /**
     * Jump to a specific state index (requires replaying from beginning)
     * @param {number} targetIndex - The index to jump to
     */
    async function jumpToState(targetIndex) {
      if (targetIndex < 0 || targetIndex >= replayStates.length) return;

      // Stop auto-play during jump
      const wasAutoPlaying = isAutoPlaying;
      stopAutoPlay();

      // Reset and replay up to target index
      messages = [];
      serviceZoneManager.clearAllServiceZones();
      visibleProviderZones.clear();

      // Replay states up to and including target
      for (let i = 0; i <= targetIndex; i++) {
        await applyReplayState(replayStates[i]);
      }

      currentStateIndex = targetIndex + 1;

      // Resume auto-play if it was active
      if (wasAutoPlaying && currentStateIndex < replayStates.length) {
        const baseDelay = replayConfig?.delay_ms || 1500;
        startAutoPlay(baseDelay);
      }
    }

    /**
     * Toggle auto-play on/off
     */
    function toggleAutoPlay() {
      if (isAutoPlaying) {
        stopAutoPlay();
      } else {
        const baseDelay = replayConfig?.delay_ms || 1500;
        startAutoPlay(baseDelay);
      }
    }

    /**
     * Change playback speed and restart auto-play if active
     * @param {number} speed - New speed multiplier
     */
    function setPlaybackSpeed(speed) {
      playbackSpeed = speed;
      if (isAutoPlaying) {
        stopAutoPlay();
        const baseDelay = replayConfig?.delay_ms || 1500;
        startAutoPlay(baseDelay);
      }
    }

    export function startNewConversation() {
      followingLatestMessage = true;
      unreadResponse = false;
      responseAnnouncement = '';
      if (chatWindowElement) chatWindowElement.scrollTop = 0;
      examplesExpanded = false;
      // Stop auto-play if active
      stopAutoPlay();

      isViewingExample = false;
      isLoadingExample = false;
      examplePlaybackPaused = false;
      currentExample = null;
      currentExampleIndex = 0;
      totalExampleStates = 0;

      // Reset enhanced replay state
      replayStates = [];
      currentStateIndex = 0;
      replayConfig = null;

      conversationId = null;
      messages = [{
        role: 'ai',
        content: starterGreeting,
        id: 'new-conversation-greeting'
      }];
      messageAttachments = new Map();
      selectedAddresses = new Map();
      manualAddressMessageId = null;
      manualAddress = '';
      tripFormOpen = false;
      tripPickup = '';
      tripDestination = '';
      answerDraft = { id: null, age: null, residence: '', binary: {} };
      submittedAnswers = new Map();
      // A new chat is a new chance to hear from the tester.
      feedbackClosed = false;
      feedbackSubmittedFor = null;

      // Clear service zones when starting new conversation
      serviceZoneManager.clearAllServiceZones();
      visibleProviderZones.clear();
      loadingProviderZones.clear();

      // Emit event to notify parent components
      dispatch('newConversationStarted');

      // Initialize a new conversation
      if (serverOnline) {
        initializeNewConversation();
      }
    }

    function trackConversationScroll() {
      if (!chatWindowElement) return;
      followingLatestMessage = chatWindowElement.scrollHeight - chatWindowElement.clientHeight - chatWindowElement.scrollTop < 48;
      if (followingLatestMessage) unreadResponse = false;
    }

    async function scrollToBottom(smooth = false, force = false) {
      // Capture the reader's position before Svelte adds the new content.
      const wasFollowing = followingLatestMessage;
      await tick();
      const chatWindow = chatWindowElement;
      if (!chatWindow) return;
      const readingHistory = chatWindow.contains(document.activeElement);
      if (!force && (!wasFollowing || !followingLatestMessage || readingHistory)) {
        unreadResponse = true;
        return;
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      chatWindow.scrollTo({ top: chatWindow.scrollHeight, behavior: smooth && !reduceMotion ? 'smooth' : 'instant' });
      unreadResponse = false;
    }

    async function jumpToLatestMessage() {
      await scrollToBottom(false, true);
      const replies = chatWindowElement?.querySelectorAll('[data-message-role="ai"]');
      replies?.[replies.length - 1]?.focus({ preventScroll: true });
    }

    async function submitTripSchedule(selection, message) {
      const button = document.activeElement;
      const sent = await handleSubmit(message, { tripSchedule: selection });
      if (document.activeElement !== document.body && document.activeElement !== button) return;
      if (sent) {
        await jumpToLatestMessage();
      } else if (button instanceof HTMLButtonElement) {
        button.focus({ preventScroll: true });
      }
    }

    function openModal(element) {
      element.showModal();
      return { destroy: () => element.close() };
    }

    function openExampleForm() {
      if (!conversationId) {
        error = "No conversation to save. Please start chatting first.";
        return;
      }
      showExampleForm = true;
      saveExampleSuccess = false;
      exampleForm = {
        title: '',
        description: ''
      };
    }

    function closeExampleForm() {
      showExampleForm = false;
      saveExampleSuccess = false;
      exampleForm = {
        title: '',
        description: ''
      };
    }

    async function saveAsExample() {
      if (!conversationId || savingAsExample) {
        return;
      }

      savingAsExample = true;
      error = null;

      try {
        const { data: exampleData, error: apiError } = await saveConversationAsExample(
          conversationId,
          {
            title: exampleForm.title || undefined,
            description: exampleForm.description || undefined
          }
        );

        if (apiError) {
          throw apiError;
        }

        console.log('Chat example saved:', exampleData);
        dispatch('exampleSaved', { example: exampleData });

        // Show success state in modal
        saveExampleSuccess = true;

      } catch (e) {
        error = `Error saving example: ${e.message}`;
        console.error('Error saving chat example:', e);
      } finally {
        savingAsExample = false;
      }
    }

</script>
  <div class="chat-layout flex flex-col h-full min-h-0 min-w-0 overflow-hidden bg-background">
    <!-- Top status bar -->
    <div class="conversation-bar flex-shrink-0 border-b border-border/40 px-3 py-2 bg-muted/30">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <!-- Left side: status indicators -->
        <div class="flex items-center gap-2">
          {#if !serverOnline}
            <div class="w-2 h-2 rounded-full bg-destructive"></div>
            <span class="text-sm text-foreground">{$t("Chat server offline")}</span>
          {:else if isViewingExample}
            <span class="text-sm text-foreground">{$t("Viewing Example")}</span>
          {:else if conversationId}
            <div class="w-2 h-2 rounded-full bg-green-500"></div>
            <span class="active-conversation-label text-sm text-foreground">{$t("Active conversation")}</span>
          {:else}
            <div class="w-2 h-2 rounded-full bg-yellow-500 animate-pulse"></div>
            <span class="text-sm text-foreground">{$t("Initializing...")}</span>
          {/if}
        </div>

        <!-- Conversation controls -->
        <div class="flex flex-wrap items-center gap-2">
          <RiderLanguageSelect />
          <button
	            type="button"
	            onclick={startNewConversation}
            disabled={loading || initializing}
            class="min-h-11 rounded-lg bg-primary disabled:opacity-50 px-3 py-1.5 text-base font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            {$t("New Chat")}
          </button>
        </div>
      </div>
    </div>

    <!-- Chat messages -->
    <!-- Scrollable history needs a tab stop so keyboard users can scroll it. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      bind:this={chatWindowElement}
      onscroll={trackConversationScroll}
      role="region"
      aria-label={$t("Conversation history")}
      tabindex="0"
      class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-3 space-y-3 chat-messages focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
    >
      {#each messages.filter(m => (m.role === 'ai' || m.role === 'human') && typeof m.content === 'string' && m.content.trim() !== '') as message, index (message.id || `${message.role}-${index}-${message.content.substring(0, 20)}`)}
        {@const isGreeting = message.id === 'initial-greeting' || message.id === 'new-conversation-greeting'}
        {@const segments = message.role === 'ai' ? buildMessageSegments(message.id, message.content) : []}
        {@const schedule = !isViewingExample && !tripFormOpen && message.id === latestAssistant?.id
          ? getAttachmentData(message.id, 'trip_schedule') : null}
        <div
          role="article"
          aria-label={$t(message.role === 'human' ? 'Your message' : 'OPTIMAT response')}
          data-message-role={message.role}
          tabindex="-1"
          class="flex gap-2 {message.role === 'human' ? 'justify-end' : 'justify-start'}"
          in:fly={{
            x: message.role === 'human' ? 20 : -20,
            y: 0,
            duration: 300,
            delay: 0
          }}
        >
          {#if message.role === 'ai'}
            <div class="flex-shrink-0 w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-sm">
              🤖
            </div>
          {/if}

          <div class="message-bubble min-w-0 {schedule ? 'flex-1 max-w-lg' : isPhone && isGreeting ? 'flex-1' : segments.some((segment) => segment.kind !== 'markdown') ? 'max-w-[94%]' : 'max-w-[75%]'} {
            message.role === 'human'
              ? 'bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-3 py-2'
              : 'bg-muted text-foreground rounded-2xl rounded-tl-sm px-3 py-2'
          }">
            {#if message.role === 'human'}
              <p lang={message.language} dir="auto" class="text-sm whitespace-pre-wrap">{message.displayText || message.content}</p>
            {:else if isGreeting}
              <div class="text-sm chat-markdown" data-testid={isPhone ? 'mobile-greeting' : 'desktop-greeting'}>
                <p>{$t(starterGreeting)}</p>
              </div>
              {#if !isViewingExample}
                <div class="mt-3 flex flex-col gap-2" role="group" aria-label={$t("What would you like to do?")} data-starter-choices>
                  {#each starterOptions as option (option.label)}
                    <button
                      type="button"
                      class="min-h-11 rounded-lg border border-primary bg-background px-3 py-2 text-start text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                      disabled={loading || !serverOnline || initializing || !conversationId || composerNeedsForm}
                      onclick={() => option.opensTripForm ? openTripForm() : handleSubmit(option.message, {}, $riderLanguage === 'en' ? '' : $t(option.label))}
                    >{$t(option.label)}</button>
                  {/each}
                </div>
                {#if tripFormOpen}
                  <form class="mt-3 grid gap-2 rounded-lg border border-border bg-background p-3" aria-label={$t("Trip locations")}
                    onsubmit={(event) => { event.preventDefault(); submitTripLocations(); }}>
                    <p id="trip-location-help" class="text-sm">{$t("Enter a place name, street address, or landmark for each location.")}</p>
                    <TripLocationInput id="trip-pickup" label={$t("Where are you starting from? (Pickup)")}
                      bind:value={tripPickup} bind:resolving={resolvingPickup} missingMessage={$t("Enter your pickup location.")} />
                    <TripLocationInput id="trip-destination" label={$t("Where are you going? (Destination)")}
                      bind:value={tripDestination} bind:resolving={resolvingDestination} missingMessage={$t("Enter your destination.")} />
                    <div class="flex flex-wrap gap-2">
                      <!-- Keep the inline suggestion list from moving the buttons between pointer down and click. -->
                      <button type="submit" onmousedown={(event) => event.preventDefault()}
                        disabled={loading || !serverOnline || !conversationId || resolvingPickup || resolvingDestination || !tripPickup.trim() || !tripDestination.trim()}
                        class="min-h-11 rounded bg-primary px-3 text-primary-foreground disabled:opacity-50">{$t("Send trip details")}</button>
                      <button type="button" disabled={loading} onmousedown={(event) => event.preventDefault()} onclick={() => { tripFormOpen = false; }}
                        class="min-h-11 rounded border border-border px-3 disabled:opacity-50">{$t("Cancel")}</button>
                    </div>
                  </form>
                {/if}
              {/if}
            {:else}
              <!-- AI message: prose with each provider's card under the paragraph naming it -->
              {#each segments as segment, segmentIndex (segmentIndex)}
                {#if segment.kind === 'markdown'}
                  <div lang={message.language} dir="auto" class="text-sm chat-markdown">
                    {@html renderMarkdown(segment.text)}
                  </div>
                {:else if segment.kind === 'trip'}
                  <!-- The trip as a dispatcher will need to hear it, so the rider can read it out. -->
                  <div class="mt-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2" aria-label={$t("Trip to book")}>
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0 text-sm">
                        <div class="font-semibold text-foreground">
                          {tripDateLabel(segment.trip, $riderLanguage)} · {segment.trip.arriveBy ? $t("arrive by") : $t("pickup")} {segment.trip.time}
                          <span class="font-normal text-foreground">
                            · {segment.trip.tripType === 'round_trip' ? $t('round trip, back at {value}').replace('{value}', () => segment.trip.returnTime) : $t("one way")}
                          </span>
                        </div>
                        <div class="mt-0.5 text-foreground">
                          {segment.trip.origin} → {segment.trip.destination}
                        </div>
                      </div>
                      <button
                        type="button"
                        class="shrink-0 rounded-md bg-primary/10 px-2 py-1 text-sm font-medium text-primary transition hover:bg-primary/15"
                        onclick={(event) => { event.stopPropagation(); copyTripDetails(segment.trip, message.id); }}
                      >
                        {copiedTripFor === message.id ? $t("Copied") : $t("Copy trip details")}
                      </button>
                    </div>
                    <p class="mt-1 text-sm text-foreground">
                      {$t("OPTIMAT can't book for you — call one of these and read them the details.")}
                    </p>
                  </div>
                {:else if segment.kind === 'transit'}
                  <TransitCard
                    transit={segment.transit}
                    selected={Boolean(mapSelectedProvider?.is_public_transit)}
                    onSelect={onProviderSelect}
                  />
                {:else}
                  <ProviderCard
                    provider={segment.provider}
                    qualified={segment.qualified}
                    trip={segment.trip}
                    selected={getProviderId(segment.provider) != null && getProviderId(segment.provider) === getProviderId(mapSelectedProvider)}
                    onSelect={onProviderSelect}
                  />
                {/if}
              {/each}

              {#if hasAttachments(message.id)}
                {@const providerSearchProgress = getProviderSearchProgress(message.id)}
                {@const addressCard = addressCardsByMessage.get(message.id)}
                {@const addressPlaces = addressCard?.places || []}
                {@const providerInfo = getAttachmentData(message.id, 'provider_info')}
                {@const webSearch = getAttachmentData(message.id, 'web_search')}
                {@const binaryChoices = getAttachmentData(message.id, 'yes_no_choices')}
                {@const ageChoices = getAttachmentData(message.id, 'age_choices')}
                {@const timeChoices = getAttachmentData(message.id, 'time_choices')}
                {@const routePlanner = getAttachmentData(message.id, 'route_planner')}

                <div class="mt-3 space-y-2">
                  {#if schedule}
                    <TripScheduleInput id={`schedule-${message.id}`} prompt={schedule} onSend={submitTripSchedule}
                      disabled={loading || !serverOnline || !conversationId} />
                  {/if}

                  {#if getAttachmentData(message.id, 'rider_answer_group')}
                    {@const group = getAttachmentData(message.id, 'rider_answer_group')}
                    {@const questions = (binaryChoices?.questions || []).filter(question => group.questionIds.includes(question.id))}
                    {@const ageOptions = [...(ageChoices?.options || []), { id: 'declined', label: $t("Would rather not say") }]}
                    {@const submitted = submittedAnswers.get(group.id)}
                    {@const draft = submitted || (answerDraft.id === group.id ? answerDraft : null)}
                    {@const missing = missingAnswers(group, questions, draft)}
                    {@const editable = activeAnswerGroup?.id === group.id && !submitted && !tripFormOpen}
                    <form class="space-y-3 rounded-lg border border-border bg-background p-3" aria-label={$t("Rider questions")}
                      onsubmit={(event) => { event.preventDefault(); submitAnswers(group, questions, ageOptions); }}>
                      {#if group.age}
                        <fieldset disabled={!editable || loading}>
                          <legend class="text-sm font-semibold">{$t("Choose your age range")}</legend>
                          <p class="text-sm">{$t("This helps check provider age requirements. You do not need to share your exact age.")}</p>
                          <div class="mt-2 flex flex-wrap gap-2">
                            {#each ageOptions as option (option.id)}
                              <button type="button" aria-pressed={draft?.age === option.id}
                                class="min-h-11 rounded-lg border border-primary px-3 py-2 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                                onclick={() => updateAnswerDraft(group.id, { age: option.id })}>{$t(option.label)}</button>
                            {/each}
                          </div>
                        </fieldset>
                      {/if}
                      {#if group.residence}
                        <div>
                          <label for={`residence-${group.id}`} class="text-sm font-semibold">{$t("What city do you live in?")}</label>
                          <input id={`residence-${group.id}`} maxlength="150" value={draft?.residence || ''}
                            disabled={!editable || loading} oninput={(event) => updateAnswerDraft(group.id, { residence: event.currentTarget.value })}
                            class="mt-2 min-h-11 w-full rounded border border-border bg-background px-3 text-base" />
                        </div>
                      {/if}
                      {#each questions as question (question.id)}
                        <fieldset disabled={!editable || loading}>
                          <legend class="text-sm font-semibold">{questionLabel(question, $riderLanguage, $t)}</legend>
                          {#if /^do you have (?:a |any )?disabilit(?:y|ies)\?$/i.test(question.question.trim())}
                            <p class="text-sm">{$t("You do not need to share a diagnosis. You can choose “Would rather not say.”")}</p>
                          {/if}
                          <div class="mt-2 flex flex-wrap gap-2">
                            {#each binaryChoices.options || [] as option (option.value)}
                              <button type="button" aria-pressed={draft?.binary[question.id]?.value === option.value}
                                class="min-h-11 rounded-lg border border-primary px-3 py-2 text-sm aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                                onclick={() => updateAnswerDraft(group.id, { binary: { ...draft?.binary, [question.id]: option } })}>{$t(option.label)}</button>
                            {/each}
                          </div>
                        </fieldset>
                      {/each}
                      {#if editable}
                        <p id={`missing-${group.id}`} class="text-sm" role="status">
                          {missing.length ? missing.map(item => $t(item)).join(' ') : $t("All questions answered. You can send your answers.")}
                        </p>
                        <button type="submit" aria-describedby={`missing-${group.id}`}
                          disabled={missing.length > 0 || loading || !serverOnline || !conversationId}
                          class="min-h-11 rounded bg-primary px-3 text-primary-foreground disabled:opacity-50">{$t("Send answers")}</button>
                      {:else if submitted}
                        <p class="text-sm">{$t("Answers sent.")}</p>
                      {/if}
                    </form>
                  {:else if isViewingExample && (ageChoices?.options?.length || binaryChoices?.questions?.length)}
                    <div class="rounded-lg border border-border bg-background p-3 text-sm">
                      {#if ageChoices?.options?.length}
                        <p class="font-semibold">{$t("Choose your age range")}</p>
                        <p>{ageChoices.options.map(option => $t(option.label)).join(' · ')}</p>
                      {/if}
                      {#each binaryChoices?.questions || [] as question (question.id)}
                        <p class="mt-2 font-semibold">{questionLabel(question, $riderLanguage, $t)}</p>
                        <p>{(binaryChoices.options || []).map(option => $t(option.label)).join(' · ')}</p>
                      {/each}
                    </div>
                  {/if}

                  {#if addressCard?.pendingDestination}
                    <div class="rounded-lg border border-border bg-background p-3 text-sm text-foreground" role="status" data-destination-pending>
                      <h3 class="font-semibold">{$t("Destination not yet confirmed")}</h3>
                      <p class="mt-2">{$t("Please confirm one of the possible locations below, or enter another address. A map match does not confirm the exact department or building.")}</p>
                    </div>
                  {/if}

                  {#if addressPlaces.length > 0}
                    <div class="rounded-lg border border-border/60 bg-background/60 px-3 py-2">
                      <div class="text-sm font-semibold text-foreground mb-1">{$t("Choose a location")}</div>
                      <div class="flex flex-col gap-2">
                        {#each addressPlaces as place (addressChoiceKey(place))}
                          <div class="rounded-md bg-muted/60 p-3 text-sm text-foreground" data-address-choice={place.address}>
                            {#if place.name && place.name !== place.address}
                              <div class="font-semibold break-words"><bdi>{place.name}</bdi></div>
                            {/if}
                            <div class="break-words"><bdi>{place.address}</bdi></div>
                            {#if place.building}<div class="mt-1"><bdi>{place.building}</bdi></div>{/if}
                            {#if place.verificationStatus === 'official' && place.sourceUrl}
                              <a class="mt-2 inline-block text-primary underline" href={place.sourceUrl} target="_blank" rel="noopener noreferrer">{$t("Official address source — please confirm")}</a>
                            {/if}
                            {#if ['Street', 'Locality', 'PostalCode', 'Region', 'Country', 'District', 'SubDistrict', 'SubRegion'].includes(place.placeType)}
                              <p class="mt-2">{$t("This is an area or road, not a specific pickup or destination. Enter a full street address or search for a specific facility.")}</p>
                            {:else if !place.selectable}
                              <p class="mt-2">{$t("Destination not yet confirmed. This result does not verify the requested facility or department.")}</p>
                            {:else if !isViewingExample}
                              <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label={addressChoiceLabel(place)}>
                                {#each place.role ? [place.role] : ['pickup', 'destination'] as role}
                                  {@const selected = selectedAddresses.get(role)}
                                  {@const isSelected = selected?.key === addressChoiceKey(place)}
                                  <button
                                    type="button"
                                    class="min-h-11 rounded-lg border border-primary bg-background px-3 py-2 font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                                    disabled={loading || !serverOnline || initializing || !conversationId || isSelected}
                                    onclick={(event) => {
                                      event.stopPropagation();
                                      selectAddressPlace(place, role);
                                    }}
                                  >
                                    {isSelected ? selected.pending ? $t('Confirming...') : $t(role === 'pickup' ? 'Pickup selected' : 'Destination selected') : $t(role === 'pickup' ? 'Use as pickup' : 'Use as destination')}
                                  </button>
                                {/each}
                              </div>
                            {/if}
                          </div>
                        {/each}
                      </div>
                    </div>
                  {/if}

                  {#if addressCard?.showManualEntry && !isViewingExample}
                    <div class="rounded-lg border border-border bg-background p-3 text-sm">
                      <button type="button" class="min-h-11 rounded-lg border border-primary px-3 py-2 font-medium text-foreground hover:bg-muted disabled:opacity-60" disabled={loading || !serverOnline || initializing} onclick={() => enterAddress(message.id, addressPlaces)}>
                        {addressPlaces.some(place => place.selectable) ? $t("None of these — enter an address") : $t("Enter an address")}
                      </button>
                      {#if manualAddressMessageId === message.id}
                        <form class="mt-3 flex flex-col gap-2" onsubmit={(event) => { event.preventDefault(); confirmManualAddress(message.id); }}>
                          <label class="font-medium" for={`manual-role-${message.id}`}>{$t("Use this address as")}</label>
                          <select id={`manual-role-${message.id}`} class="min-h-11 rounded border border-border bg-background px-3 text-foreground" bind:value={manualAddressRole}>
                            <option value="pickup">{$t("Pickup")}</option>
                            <option value="destination">{$t("Destination")}</option>
                          </select>
                          <label class="font-medium" for={`manual-address-${message.id}`}>{$t("Full street address and city")}</label>
                          <input id={`manual-address-${message.id}`} class="min-h-11 w-full rounded border border-border bg-background px-3 text-foreground" bind:value={manualAddress} dir="auto" required />
                          <button type="submit" class="min-h-11 self-start rounded-lg border border-primary px-3 py-2 font-medium text-foreground disabled:opacity-60" disabled={loading || !serverOnline || !manualAddress.trim()}>{$t("Confirm address")}</button>
                        </form>
                      {/if}
                    </div>
                  {/if}

                  {#if timeChoices?.options?.length}
                    <div role="group" aria-label={questionLabel(timeChoices, $riderLanguage, $t)} class="rounded-lg border border-border bg-background p-3" data-time-choices>
                      <p class="text-sm font-semibold">{questionLabel(timeChoices, $riderLanguage, $t)}</p>
                      <div class="mt-2 flex flex-wrap gap-2">
                        {#each timeChoices.options as option}
                          <button type="button" class="min-h-11 rounded-lg border border-primary px-3 py-2 text-sm font-medium" disabled={loading || !serverOnline || composerNeedsForm} onclick={() => handleSubmit(option.message, {}, $riderLanguage === 'en' ? '' : $t(option.label))}>{$t(option.label)}</button>
                        {/each}
                      </div>
                    </div>
                  {/if}
                  {#if routePlanner}<RoutePlanner plan={routePlanner} />{/if}
                  {#if providerInfo}
                    <details class="rounded-lg border border-border bg-background p-3" data-provider-details-disclosure>
                      <summary class="cursor-pointer text-sm font-semibold">{$t("View provider details")}</summary>
                      <div class="mt-3"><ProviderDetails info={providerInfo} /></div>
                    </details>
                  {/if}

                  {#if webSearch}
                    <details class="rounded-lg border border-border/60 bg-background/60 px-3 py-2">
                      <summary class="cursor-pointer text-sm text-foreground select-none">
                        {$t("Web search")}
                      </summary>
                      {#if typeof webSearch?.answer === 'string' && webSearch.answer.trim() && !/^[\s]*[\[{]/.test(webSearch.answer)}
                        <div class="mt-2 text-sm text-foreground whitespace-pre-wrap">{webSearch.answer}</div>
                      {:else}
                        <p class="mt-2 text-sm text-foreground">{$t("No additional source summary is available.")}</p>
                      {/if}
                      {#if Array.isArray(webSearch?.sources)}
                        <div class="mt-2 space-y-1">
                          {#each webSearch.sources.slice(0, 5) as source, idx}
                            {#if typeof source?.url === 'string' && /^https?:\/\//i.test(source.url)}
                              <a class="block break-words text-sm text-primary underline" href={source.url} target="_blank" rel="noopener noreferrer">
                                {typeof source.title === 'string' && source.title.trim() && !/^[\s]*[\[{]/.test(source.title) ? source.title : `Source ${idx + 1}`}
                              </a>
                            {/if}
                          {/each}
                        </div>
                      {/if}
                    </details>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>

          {#if message.role === 'human'}
            <div class="flex-shrink-0 w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-sm">
              👤
            </div>
          {/if}
        </div>

        <!-- Feedback follows the newest set of recommendations, while the tester can still see them. -->
        <!-- Feedback is not offered mid-reply, but an answered bubble stays put while the next
             reply streams rather than blinking out of the thread. -->
        {#if message.id === feedbackMessageId && (feedbackSubmittedFor === message.id || (!loading && !isStreaming))}
          {#key message.id}
            <FeedbackPrompt
              {conversationId}
              messageId={message.id}
              getTranscript={getFeedbackTranscript}
              context={getFeedbackContext(message.id)}
              onSubmitted={() => { feedbackSubmittedFor = message.id; }}
              onDismiss={() => { feedbackClosed = true; }}
            />
          {/key}
        {/if}
      {/each}

      {#if loading || isStreaming}
        <div class="flex gap-2 justify-start" in:fade={{ duration: 300 }}>
          <div class="flex-shrink-0 w-7 h-7 rounded-full bg-gradient-to-br from-purple-500/20 to-blue-500/20 flex items-center justify-center text-sm thinking-avatar">
            🧠
          </div>
          <div class="thinking-bubble rounded-2xl rounded-tl-sm px-3 py-2 max-w-[75%]">
            <!-- Show current thought: either tool call or streaming text -->
            {#if currentTool}
              <!-- Current tool being executed -->
              <div class="flex items-center gap-2 text-sm">
                {#if currentTool.status === 'running'}
                  <div class="animate-spin rounded-full h-4 w-4 border-2 border-purple-400 border-t-transparent"></div>
                  <span class="text-purple-600 dark:text-purple-300 font-medium">
                    {#if currentTool.name === 'search_addresses_from_user_query'}
                      🔍 Searching for addresses...
                    {:else if currentTool.name === 'find_providers'}
                      🚌 Finding transportation providers...
                    {:else if currentTool.name === 'assess_eligibility'}
                      📋 Checking provider eligibility...
                    {:else}
                      ⚙️ {currentTool.name}...
                    {/if}
                  </span>
                {:else}
                  <svg class="w-4 h-4 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>
                  </svg>
                  <span class="text-green-600 dark:text-green-400 font-medium">
                    {#if currentTool.name === 'search_addresses_from_user_query'}
                      ✓ Found addresses
                    {:else if currentTool.name === 'find_providers'}
                      ✓ Found providers
                    {:else if currentTool.name === 'assess_eligibility'}
                      ✓ Checked eligibility
                    {:else}
                      ✓ {currentTool.name} complete
                    {/if}
                  </span>
                {/if}
              </div>
            {:else if streamingMessage}
              <!-- Streaming AI response -->
              <div class="text-sm prose prose-sm dark:prose-invert max-w-none chat-markdown">
                {@html renderMarkdown(streamingMessage)}
                <span class="typing-cursor inline-block ml-0.5">▊</span>
              </div>
            {:else}
              <!-- Initial thinking indicator -->
              <div class="flex items-center gap-2">
                <div class="flex space-x-1">
                  <div class="w-1.5 h-1.5 bg-purple-500/70 rounded-full animate-bounce" style="animation-delay: 0ms"></div>
                  <div class="w-1.5 h-1.5 bg-purple-500/70 rounded-full animate-bounce" style="animation-delay: 150ms"></div>
                  <div class="w-1.5 h-1.5 bg-purple-500/70 rounded-full animate-bounce" style="animation-delay: 300ms"></div>
                </div>
                <span class="text-sm text-purple-600 dark:text-purple-300 font-medium">{$t("Thinking...")}</span>
              </div>
            {/if}
          </div>
        </div>
      {:else if isLoadingExample}
        <div class="flex gap-2 justify-start" in:fade={{ duration: 300 }}>
          <div class="flex-shrink-0 w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
            <div class="animate-spin rounded-full h-3 w-3 border-2 border-primary border-t-transparent"></div>
          </div>
          <div class="bg-muted rounded-2xl rounded-tl-sm px-3 py-2">
            <span class="text-sm text-foreground">Loading example...</span>
          </div>
        </div>
      {/if}

      <!-- Desktop examples stay collapsed until the rider chooses to view them. -->
      {#if !isPhone && $$slots.examples && !isViewingExample && replayStates.length === 0 && !messages.some((message) => message.role === 'human')}
        <div class="pt-1">
          <button
            type="button"
            class="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary/50"
            aria-expanded={examplesExpanded}
            aria-controls="chat-examples"
            onclick={() => { examplesExpanded = !examplesExpanded; }}
          >
            {examplesExpanded ? $t("Hide examples") : $t("Show examples")}
          </button>
          <div id="chat-examples" hidden={!examplesExpanded} class="mt-3">
            {#if examplesExpanded}
              <slot name="examples" />
            {/if}
          </div>
        </div>
      {/if}

      {#if error}
        <div role="alert" class="bg-destructive/10 border border-destructive/40 text-destructive p-3 rounded-lg text-sm">
          {localizedError(error, $riderLanguage, $t)}
        </div>
      {/if}
      {#if statusMessage}
        <div class="bg-muted border border-border/60 text-foreground p-3 rounded-lg text-sm" aria-live="polite">
          {$t(statusMessage)}
        </div>
      {/if}

    </div>

    <div role="status" aria-live="polite" aria-atomic="true" class="sr-only">{$t(responseAnnouncement)}</div>
    {#if unreadResponse}
      <button type="button" onclick={jumpToLatestMessage} class="self-center shrink-0 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-primary">
        {$t("Jump to latest message")}
      </button>
    {/if}

    <!-- Input form (hidden during example viewing) -->
    {#if !isViewingExample}
	      <form
	        bind:this={composerElement}
	        onsubmit={(e) => {
	          e.preventDefault();
	          handleSubmit();
	        }}
	        class="chat-composer flex-shrink-0 border-t border-border/40 bg-card px-3 py-3"
	      >
        {#if composerNeedsForm}
          <p class="text-sm" role="status">{$t("Complete the form in the conversation to send your answers.")}</p>
        {/if}
        <label for="chat-question" class="composer-label mb-2 block text-sm font-medium text-foreground">{$t("Your question")}</label>
        <div class="composer-controls">
          <textarea
            id="chat-question"
            bind:this={messageInputElement}
            bind:value={userInput}
            dir="auto"
            placeholder={$t(serverOnline ? messageSuggestion : "Chat unavailable")}
            class="min-w-0 w-full resize-none rounded-lg border-2 border-primary/60 bg-background px-3 py-2 text-base shadow-sm placeholder:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed min-h-[60px] max-h-[120px]"
            disabled={!serverOnline || initializing}
            aria-busy={loading}
            aria-describedby="chat-booking-notice"
	            onkeydown={(e) => {
	              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
	                e.preventDefault();
                if (!loading) handleSubmit();
              }
            }}
          ></textarea>
          <button
            type="button"
            onclick={toggleRecording}
            disabled={loading || !serverOnline || initializing || isTranscribing}
            aria-label={$riderLanguage === 'en' ? (isTranscribing ? 'Transcribing voice input' : isRecording ? 'Stop voice recording' : 'Start voice input') : $t(isTranscribing ? 'Transcribing...' : isRecording ? 'Stop recording' : 'Voice input (English)')}
            aria-pressed={isRecording}
            aria-busy={isTranscribing}
            aria-describedby="voice-input-status"
            title={$riderLanguage === 'en' ? (isTranscribing ? 'Transcribing voice input' : isRecording ? 'Stop voice recording' : 'Start voice input') : $t(isTranscribing ? 'Transcribing...' : isRecording ? 'Stop recording' : 'Voice input (English)')}
            class={`composer-action voice-button self-end shrink-0 rounded-lg border-2 px-4 py-2 text-base font-semibold transition flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed ${
              isRecording
                ? 'border-destructive bg-destructive text-white hover:bg-destructive/90'
                : 'border-primary bg-primary/10 text-foreground hover:bg-primary/20'
            }`}
          >
            {#if isTranscribing}
              <div aria-hidden="true" class="animate-spin rounded-full h-6 w-6 border-2 border-current border-t-transparent"></div>
              <span>{$t("Transcribing...")}</span>
            {:else if isRecording}
              <SquareIcon size={24} strokeWidth={2.5} aria-hidden="true" />
              <span>{$t("Stop recording")}</span>
            {:else}
              <MicIcon size={24} strokeWidth={2.25} aria-hidden="true" />
              <span>{$t($riderLanguage === 'en' ? 'Voice input' : 'Voice input (English)')}</span>
            {/if}
          </button>
          <button
            bind:this={sendButtonElement}
            type="button"
            onclick={loading ? cancelActiveRequest : handleSubmit}
            disabled={!loading && (!serverOnline || !userInput.trim() || composerNeedsForm)}
            aria-label={$t(loading ? 'Stop generating response' : 'Send message')}
            class="composer-action self-end px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed transition text-sm font-medium"
          >
            {#if loading}
              <div class="flex items-center gap-2">
                <SquareIcon size={13} strokeWidth={2.5} />
                <span>{$t("Stop")}</span>
              </div>
            {:else}
              {$t("Send")}
            {/if}
          </button>
        </div>
        <p id="chat-booking-notice" class="mt-2 text-sm leading-5 text-foreground">
          {$t("OPTIMAT does not book rides.")}<span class="booking-contact">{' '}{$t("Contact the provider to book.")}</span>
        </p>
        {#if serverOnline}
          <div id="voice-input-status" role="status" aria-live="polite" aria-atomic="true" class="text-sm text-foreground mt-2 px-1">
            {#if isRecording}
              {$t("Recording... tap Stop recording when finished. Then review your text and tap Send.")}
            {:else if isTranscribing}
              {$t("Converting your voice to text. Please wait, then review your text and tap Send.")}
            {:else}
              <span class="composer-hint">
                <span class="hidden md:inline">{$t("Enter to send · Shift+Enter for new line")}</span>
                <span class="md:hidden">{$t("Type your question, then tap Send")}</span>
              </span>
            {/if}
          </div>
        {/if}
      </form>
    {:else}
      <!-- Enhanced Playback Controls for example viewing -->
      <div class="flex-shrink-0 border-t border-border/40 bg-card px-3 py-3">
        {#if replayStates.length > 0}
          <!-- New replay endpoint controls -->
          <div class="flex flex-col gap-2">
            <!-- Progress bar and state counter -->
            <div class="flex items-center gap-3">
              <input
                type="range"
                aria-label="Example playback position"
                min="0"
                max={replayStates.length - 1}
                bind:value={currentStateIndex}
	                onchange={() => jumpToState(currentStateIndex)}
	                oninput={(e) => { if (!isAutoPlaying) jumpToState(parseInt(e.target.value)); }}
                class="flex-1 h-1.5 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                disabled={isAutoPlaying}
              />
              <span class="text-sm text-foreground whitespace-nowrap min-w-[4rem] text-right">
                {Math.min(currentStateIndex + 1, replayStates.length)} / {replayStates.length}
              </span>
            </div>

            <!-- Playback controls row -->
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <!-- Play/Pause button -->
                <button
	                  onclick={toggleAutoPlay}
                  disabled={currentStateIndex >= replayStates.length}
                  class="p-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  title={isAutoPlaying ? 'Pause' : 'Play'}
                  aria-label={isAutoPlaying ? 'Pause example playback' : 'Play example'}
                >
                  {#if isAutoPlaying}
                    <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/>
                    </svg>
                  {:else}
                    <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z"/>
                    </svg>
                  {/if}
                </button>

                <!-- Next button -->
                <button
	                  onclick={advanceReplay}
                  disabled={currentStateIndex >= replayStates.length || isAutoPlaying}
                  class="p-2 rounded-lg bg-muted hover:bg-muted/80 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  title="Next"
                  aria-label="Next example message"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                  </svg>
                </button>

                <!-- Speed selector -->
                <select
                  aria-label="Example playback speed"
                  bind:value={playbackSpeed}
	                  onchange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                  class="text-sm bg-muted border-0 rounded-lg px-2 py-1.5 cursor-pointer focus:ring-1 focus:ring-primary"
                >
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1x</option>
                  <option value={1.5}>1.5x</option>
                  <option value={2}>2x</option>
                </select>
              </div>

              <!-- Status indicator -->
              <div class="flex items-center gap-2">
                {#if currentStateIndex >= replayStates.length}
                  <span class="text-sm text-foreground italic">Example completed</span>
                {:else if isAutoPlaying}
                  <span class="text-sm text-primary flex items-center gap-1">
                    <span class="w-1.5 h-1.5 bg-primary rounded-full animate-pulse"></span>
                    Playing
                  </span>
                {/if}
              </div>
            </div>
          </div>
        {:else}
          <!-- Legacy playback controls (fallback for buildConversationStates) -->
          <div class="flex justify-end">
            {#if currentExampleIndex < totalExampleStates}
              <button
	                onclick={continueExamplePlayback}
                class="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition text-sm font-medium flex items-center gap-2"
              >
                <span>Continue</span>
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                </svg>
              </button>
            {:else}
              <div class="text-sm text-foreground italic">
                Example completed
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/if}

    <!-- Save as Example Modal -->
    {#if showExampleForm}
      <dialog
        use:openModal
        class="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
        aria-labelledby="modal-title"
        oncancel={(event) => { event.preventDefault(); closeExampleForm(); }}
        onkeydown={containDialogTab}
      >
          {#if saveExampleSuccess}
            <!-- Success state -->
            <div class="text-center py-4">
              <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                <svg class="w-8 h-8 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                </svg>
              </div>
              <h3 id="modal-title" class="text-lg font-semibold text-foreground mb-2">Example Saved!</h3>
              <p class="text-sm text-foreground mb-6">
                {#if exampleForm.title}
                  "{exampleForm.title}" has been saved to your examples.
                {:else}
                  This conversation has been saved as an example.
                {/if}
              </p>
              <div class="flex justify-center gap-3">
                <button
	                  onclick={closeExampleForm}
                  class="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors text-sm font-medium"
                >
                  Done
                </button>
              </div>
            </div>
          {:else}
            <!-- Form state -->
            <div class="flex justify-between items-center mb-4">
              <div class="flex items-center gap-2">
                <div class="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <svg class="w-4 h-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/>
                  </svg>
                </div>
                <h3 id="modal-title" class="text-lg font-semibold text-foreground">Save as Example</h3>
              </div>
              <button
	                onclick={closeExampleForm}
                class="text-foreground hover:text-foreground transition-colors rounded-lg p-1 hover:bg-muted"
                aria-label="Close modal"
              >
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                </svg>
              </button>
            </div>

            <p class="text-sm text-foreground mb-4">
              Save this conversation as an example for training or demonstration purposes.
            </p>

	            <form onsubmit={(e) => {
	              e.preventDefault();
	              saveAsExample();
	            }} class="space-y-4">
              <div>
                <label for="example-title" class="block text-sm font-medium text-foreground mb-1.5">
                  Title <span class="text-foreground font-normal">(required)</span>
                </label>
                <input
                  id="example-title"
                  type="text"
                  bind:value={exampleForm.title}
                  placeholder="e.g., Finding transit providers in Walnut Creek"
                  required
                  class="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary text-foreground placeholder:text-foreground"
                />
              </div>

              <div>
                <label for="example-description" class="block text-sm font-medium text-foreground mb-1.5">
                  Description <span class="text-foreground font-normal">(optional)</span>
                </label>
                <textarea
                  id="example-description"
                  bind:value={exampleForm.description}
                  placeholder="What does this conversation demonstrate?"
                  rows="3"
                  class="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary text-foreground placeholder:text-foreground resize-none"
                ></textarea>
              </div>

              <div class="flex justify-end gap-3 pt-2">
                <button
                  type="button"
	                  onclick={closeExampleForm}
                  class="px-4 py-2 text-foreground bg-muted hover:bg-muted/80 rounded-lg transition-colors text-sm font-medium"
                >
                  {$t("Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={savingAsExample || !exampleForm.title.trim()}
                  class="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2 text-sm font-medium"
                >
                  {#if savingAsExample}
                    <div class="animate-spin rounded-full h-4 w-4 border-2 border-primary-foreground border-t-transparent"></div>
                    <span>Saving...</span>
                  {:else}
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/>
                    </svg>
                    <span>Save Example</span>
                  {/if}
                </button>
              </div>
            </form>
          {/if}
      </dialog>
    {/if}
  </div>

  <style>
    .chat-layout {
      container-type: size;
      container-name: chat;
    }

    .chat-messages {
      scroll-behavior: auto;
      min-width: 0;
      overflow-x: hidden;
      overflow-wrap: anywhere;
    }

    .message-bubble {
      overflow-wrap: anywhere;
    }

    .chat-markdown :global(table) {
      display: block;
      max-width: 100%;
      overflow-x: auto;
    }

    .chat-composer {
      padding-bottom: calc(0.75rem + env(safe-area-inset-bottom));
    }

    .composer-controls {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      gap: 0.5rem;
    }

    .composer-controls textarea {
      grid-column: 1 / -1;
    }

    .composer-action {
      height: 3rem;
      min-height: 3rem;
    }

    @container chat (min-width: 600px) {
      .composer-controls {
        grid-template-columns: minmax(0, 1fr) auto auto;
      }

      .composer-controls textarea {
        grid-column: auto;
      }
    }

    /* Leave room to read history with a keyboard open or in landscape. */
    @container chat (max-width: 430px) and (max-height: 440px) {
      .conversation-bar {
        padding: 0.25rem 0.5rem;
      }

      .active-conversation-label {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }

    @container chat (max-height: 440px) {
      .chat-composer {
        padding: 0.5rem;
        padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
      }

      .composer-controls {
        grid-template-columns: minmax(0, 1fr) auto auto;
      }

      .composer-controls textarea {
        grid-column: auto;
        min-height: 3rem;
        height: 3rem;
      }

      .voice-button {
        padding: 0.5rem;
      }

      .voice-button span,
      .booking-contact,
      .composer-label,
      .composer-hint {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }

    @container chat (max-width: 600px) {
      .message-bubble {
        max-width: calc(100% - 2.25rem);
      }
    }

    @keyframes bounce {
      0%, 80%, 100% {
        transform: translateY(0);
      }
      40% {
        transform: translateY(-10px);
      }
    }

    .typing-cursor {
      display: inline-block;
      animation: blink 1s infinite;
      font-weight: bold;
      margin-left: 1px;
      color: #a855f7;
    }

    @keyframes blink {
      0%, 50% {
        opacity: 1;
      }
      51%, 100% {
        opacity: 0;
      }
    }

    /* Thinking bubble styles */
    .thinking-bubble {
      background: linear-gradient(135deg,
        rgba(168, 85, 247, 0.08) 0%,
        rgba(59, 130, 246, 0.08) 50%,
        rgba(168, 85, 247, 0.08) 100%
      );
      border: 1px solid rgba(168, 85, 247, 0.25);
      box-shadow:
        0 0 15px rgba(168, 85, 247, 0.1),
        0 0 30px rgba(59, 130, 246, 0.05);
      animation: thinking-glow 2s ease-in-out infinite;
    }

    @keyframes thinking-glow {
      0%, 100% {
        box-shadow:
          0 0 15px rgba(168, 85, 247, 0.1),
          0 0 30px rgba(59, 130, 246, 0.05);
        border-color: rgba(168, 85, 247, 0.25);
      }
      50% {
        box-shadow:
          0 0 20px rgba(168, 85, 247, 0.2),
          0 0 40px rgba(59, 130, 246, 0.1);
        border-color: rgba(168, 85, 247, 0.4);
      }
    }

    .thinking-avatar {
      animation: thinking-pulse 2s ease-in-out infinite;
    }

    @keyframes thinking-pulse {
      0%, 100% {
        transform: scale(1);
        opacity: 1;
      }
      50% {
        transform: scale(1.05);
        opacity: 0.9;
      }
    }

    /* Dark mode adjustments for thinking bubble */
    :global(.dark) .thinking-bubble {
      background: linear-gradient(135deg,
        rgba(168, 85, 247, 0.12) 0%,
        rgba(59, 130, 246, 0.12) 50%,
        rgba(168, 85, 247, 0.12) 100%
      );
      border-color: rgba(168, 85, 247, 0.35);
    }

    /* Chat markdown styles with better spacing */
    .chat-markdown {
      line-height: 1.6;
    }

    .chat-markdown :global(p) {
      margin-top: 0.75em;
      margin-bottom: 0.75em;
    }

    .chat-markdown {
      --tw-prose-body: currentColor;
      --tw-prose-invert-body: currentColor;
    }

    .chat-markdown :global(p:first-child) {
      margin-top: 0;
    }

    .chat-markdown :global(p:last-child) {
      margin-bottom: 0;
    }

    .chat-markdown :global(ul),
    .chat-markdown :global(ol) {
      margin-top: 0.75em;
      margin-bottom: 0.75em;
      padding-inline-start: 1.5em;
    }

    .chat-markdown :global(li) {
      margin-top: 0.4em;
      margin-bottom: 0.4em;
    }

    .chat-markdown :global(li p) {
      margin-top: 0.25em;
      margin-bottom: 0.25em;
    }

    .chat-markdown :global(strong) {
      font-weight: 600;
      color: inherit;
    }

    .chat-markdown :global(h1),
    .chat-markdown :global(h2),
    .chat-markdown :global(h3) {
      font-weight: 600;
      margin-top: 1em;
      margin-bottom: 0.5em;
      line-height: 1.3;
    }

    .chat-markdown :global(h1:first-child),
    .chat-markdown :global(h2:first-child),
    .chat-markdown :global(h3:first-child) {
      margin-top: 0;
    }

    .chat-markdown :global(code) {
      background: rgba(0, 0, 0, 0.08);
      padding: 0.15rem 0.35rem;
      border-radius: 0.25rem;
      font-size: 0.85em;
      font-family: ui-monospace, monospace;
    }

    :global(.dark) .chat-markdown :global(code) {
      background: rgba(255, 255, 255, 0.12);
    }

    .chat-markdown :global(pre) {
      background: rgba(0, 0, 0, 0.05);
      padding: 0.75em 1em;
      border-radius: 0.5rem;
      overflow-x: auto;
      margin: 0.75em 0;
    }

    :global(.dark) .chat-markdown :global(pre) {
      background: rgba(255, 255, 255, 0.08);
    }

    .chat-markdown :global(a) {
      color: #1d4ed8;
      text-decoration: underline;
    }

    :global(.dark) .chat-markdown :global(a) {
      color: #93c5fd;
    }

    .chat-markdown :global(a:hover) {
      color: #2563eb;
    }

    .chat-markdown :global(blockquote) {
      border-inline-start: 3px solid rgba(168, 85, 247, 0.4);
      padding-inline-start: 1em;
      margin: 0.75em 0;
      color: inherit;
    }

    .chat-markdown :global(hr) {
      border: none;
      border-top: 1px solid rgba(0, 0, 0, 0.1);
      margin: 1em 0;
    }

    :global(.dark) .chat-markdown :global(hr) {
      border-top-color: rgba(255, 255, 255, 0.1);
    }

    /* Playback slider styles */
    input[type="range"] {
      -webkit-appearance: none;
      appearance: none;
      background: transparent;
      cursor: pointer;
    }

    input[type="range"]::-webkit-slider-runnable-track {
      height: 6px;
      border-radius: 3px;
      background: hsl(var(--muted));
    }

    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: hsl(var(--primary));
      margin-top: -4px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      transition: transform 0.1s ease;
    }

    input[type="range"]::-webkit-slider-thumb:hover {
      transform: scale(1.1);
    }

    input[type="range"]::-moz-range-track {
      height: 6px;
      border-radius: 3px;
      background: hsl(var(--muted));
    }

    input[type="range"]::-moz-range-thumb {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: hsl(var(--primary));
      border: none;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      transition: transform 0.1s ease;
    }

    input[type="range"]::-moz-range-thumb:hover {
      transform: scale(1.1);
    }

    input[type="range"]:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    input[type="range"]:disabled::-webkit-slider-thumb {
      background: hsl(var(--muted-foreground));
    }

    input[type="range"]:disabled::-moz-range-thumb {
      background: hsl(var(--muted-foreground));
    }

    @media (max-width: 767px) {
      .chat-messages {
        padding-inline: 1rem;
        font-size: 1rem;
      }

      .chat-markdown {
        font-size: 0.95rem;
        line-height: 1.55;
      }
    }
  </style>
