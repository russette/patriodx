const fs = require("fs");

const file = "script.js";
let s = fs.readFileSync(file, "utf8");

function replaceOnce(oldText, newText, label) {
    const first = s.indexOf(oldText);

    if (first < 0 || s.indexOf(oldText, first + oldText.length) >= 0) {
        throw new Error(
            `STOP: Expected exactly one matching section for: ${label}`
        );
    }

    s = s.slice(0, first) + newText + s.slice(first + oldText.length);
    console.log("PATCHED:", label);
}

/* ---------------------------------------------------------
   1. VOICE NOTE HELPERS
--------------------------------------------------------- */

const voiceHelpers = `
/* =========================================================
   PATRIODX VOICE NOTES
========================================================= */

window.patriodxVoiceRecording = null;
window.patriodxVoiceStream = null;
window.patriodxVoiceChunks = [];
window.patriodxVoiceBlob = null;
window.patriodxVoicePreviewUrl = null;
window.patriodxVoiceTimer = null;
window.patriodxVoiceSeconds = 0;
window.patriodxVoiceMimeType = "";

async function canSendPATRIODXVoice(conversationId) {
    if (!currentUser || !conversationId) return false;

    try {
        const { data, error } = await supabaseClient.rpc(
            "patriodx_voice_conversation_allowed",
            {
                p_conversation_id: conversationId,
                p_user_id: currentUser.id
            }
        );

        if (error) throw error;

        return data === true;
    } catch (error) {
        console.error("Voice permission check failed:", error);
        return false;
    }
}

function releasePATRIODXVoiceStream() {
    if (window.patriodxVoiceTimer) {
        clearInterval(window.patriodxVoiceTimer);
        window.patriodxVoiceTimer = null;
    }

    if (window.patriodxVoiceStream) {
        window.patriodxVoiceStream.getTracks().forEach(track => track.stop());
        window.patriodxVoiceStream = null;
    }
}

function cancelPATRIODXVoiceRecording() {
    const recorder = window.patriodxVoiceRecording;

    if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
    }

    window.patriodxVoiceRecording = null;
    window.patriodxVoiceChunks = [];
    window.patriodxVoiceBlob = null;
    window.patriodxVoiceSeconds = 0;

    releasePATRIODXVoiceStream();

    if (window.patriodxVoicePreviewUrl) {
        URL.revokeObjectURL(window.patriodxVoicePreviewUrl);
        window.patriodxVoicePreviewUrl = null;
    }

    const panel = document.getElementById("patriodxVoicePanel");
    const microphone = document.getElementById("patriodxVoiceButton");

    if (panel) {
        panel.hidden = true;
        panel.innerHTML = "";
    }

    if (microphone) {
        microphone.disabled = false;
        microphone.hidden = false;
    }
}

async function getPATRIODXVoiceUrl(path) {
    if (!path) return null;

    const { data, error } = await supabaseClient.storage
        .from("message-voice-notes")
        .createSignedUrl(path, 1800);

    if (error) {
        console.error("Could not create voice-note link:", error);
        return null;
    }

    return data?.signedUrl || null;
}

async function uploadPATRIODXVoiceNote(blob, conversationId) {
    if (!currentUser || !blob || !conversationId) return null;

    if (blob.size > 10 * 1024 * 1024) {
        showPATRIODXToast("Voice notes must be 10 MB or smaller.", "warning");
        return null;
    }

    const mime = (blob.type || "audio/webm").split(";")[0].toLowerCase();

    const extensions = {
        "audio/webm": "webm",
        "audio/mp4": "mp4",
        "audio/aac": "aac",
        "audio/mpeg": "mp3",
        "audio/ogg": "ogg",
        "audio/wav": "wav",
        "audio/x-wav": "wav"
    };

    const extension = extensions[mime];

    if (!extension) {
        showPATRIODXToast("This recording format is not supported.", "warning");
        return null;
    }

    const path =
        \`\${currentUser.id}/\${conversationId}/\${crypto.randomUUID()}.\${extension}\`;

    const { error } = await supabaseClient.storage
        .from("message-voice-notes")
        .upload(path, blob, {
            upsert: false,
            contentType: mime
        });

    if (error) {
        console.error("Voice-note upload failed:", error);
        showPATRIODXToast("Could not upload voice note.", "error");
        return null;
    }

    return path;
}

function createPATRIODXVoicePlayer(url) {
    return \`
        <div class="patriodx-voice-message">
            <audio controls preload="none"
                   src="\${safe(url)}"
                   aria-label="Voice message"></audio>
        </div>
    \`;
}

async function sendPATRIODXVoiceNote() {
    const blob = window.patriodxVoiceBlob;
    const conversationId = activeConversationId;

    if (!blob || !currentUser || !conversationId) return;

    if (!(await canSendPATRIODXVoice(conversationId))) {
        showPATRIODXToast(
            "Voice notes are available only when you follow each other.",
            "warning"
        );
        cancelPATRIODXVoiceRecording();
        return;
    }

    const sendButton = document.getElementById("patriodxVoiceSend");
    if (sendButton) sendButton.disabled = true;

    try {
        showPATRIODXToast("Uploading voice note…", "info");

        const path = await uploadPATRIODXVoiceNote(blob, conversationId);

        if (!path) return;

        // Recheck eligibility immediately before inserting the message.
        if (
            activeConversationId !== conversationId ||
            !(await canSendPATRIODXVoice(conversationId))
        ) {
            await supabaseClient.storage
                .from("message-voice-notes")
                .remove([path]);

            showPATRIODXToast(
                "Voice-note permission is no longer available.",
                "warning"
            );
            return;
        }

        const { error } = await supabaseClient
            .from("messages")
            .insert({
                conversation_id: conversationId,
                sender_id: currentUser.id,
                content: "",
                attachment_url: path,
                message_type: "voice"
            });

        if (error) throw error;

        cancelPATRIODXVoiceRecording();
        void loadConversations({ silent: true });

        showPATRIODXToast("Voice note sent.", "success");

    } catch (error) {
        console.error("Could not send voice note:", error);

        showPATRIODXToast(
            "Voice note wasn't sent. Please try again.",
            "error"
        );

    } finally {
        if (sendButton) sendButton.disabled = false;
    }
}

async function startPATRIODXVoiceRecording() {
    if (!currentUser || !activeConversationId) return;

    if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
    ) {
        showPATRIODXToast(
            "Voice recording is not supported by this browser.",
            "warning"
        );
        return;
    }

    const conversationId = activeConversationId;
    const microphone = document.getElementById("patriodxVoiceButton");
    const panel = document.getElementById("patriodxVoicePanel");

    if (!(await canSendPATRIODXVoice(conversationId))) {
        showPATRIODXToast(
            "Voice notes require you to follow each other.",
            "warning"
        );
        return;
    }

    if (activeConversationId !== conversationId) return;

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });

        if (activeConversationId !== conversationId) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }

        const formats = [
            "audio/webm;codecs=opus",
            "audio/mp4",
            "audio/webm",
            "audio/ogg;codecs=opus"
        ];

        const mimeType = formats.find(type =>
            MediaRecorder.isTypeSupported(type)
        );

        const recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);

        window.patriodxVoiceStream = stream;
        window.patriodxVoiceRecording = recorder;
        window.patriodxVoiceChunks = [];
        window.patriodxVoiceBlob = null;
        window.patriodxVoiceSeconds = 0;

        recorder.ondataavailable = event => {
            if (event.data?.size) {
                window.patriodxVoiceChunks.push(event.data);
            }
        };

        recorder.onerror = event => {
            console.error("Voice recording error:", event.error);
            cancelPATRIODXVoiceRecording();
            showPATRIODXToast("Recording failed.", "error");
        };

        recorder.onstop = () => {
            releasePATRIODXVoiceStream();

            if (!window.patriodxVoiceChunks.length) {
                cancelPATRIODXVoiceRecording();
                return;
            }

            const actualType =
                recorder.mimeType ||
                window.patriodxVoiceChunks[0].type ||
                "audio/webm";

            window.patriodxVoiceBlob = new Blob(
                window.patriodxVoiceChunks,
                { type: actualType }
            );

            window.patriodxVoicePreviewUrl =
                URL.createObjectURL(window.patriodxVoiceBlob);

            if (microphone) microphone.hidden = true;

            if (panel) {
                panel.hidden = false;
                panel.innerHTML = \`
                    <div class="patriodx-voice-preview">
                        <audio controls
                               src="\${safe(window.patriodxVoicePreviewUrl)}">
                        </audio>
                        <div class="patriodx-voice-preview-actions">
                            <button type="button" id="patriodxVoiceSend">
                                Send voice note
                            </button>
                            <button type="button" id="patriodxVoiceCancel">
                                Cancel
                            </button>
                        </div>
                    </div>
                \`;

                document.getElementById("patriodxVoiceSend")
                    ?.addEventListener("click", sendPATRIODXVoiceNote);

                document.getElementById("patriodxVoiceCancel")
                    ?.addEventListener("click", cancelPATRIODXVoiceRecording);
            }
        };

        recorder.start(1000);

        if (microphone) microphone.disabled = true;

        if (panel) {
            panel.hidden = false;
            panel.innerHTML = \`
                <div class="patriodx-recording-status">
                    <span class="patriodx-recording-dot"></span>
                    <span id="patriodxVoiceTimer">Recording 0:00</span>
                    <button type="button" id="patriodxVoiceStop">
                        Stop
                    </button>
                    <button type="button" id="patriodxVoiceCancel">
                        Cancel
                    </button>
                </div>
            \`;

            document.getElementById("patriodxVoiceStop")
                ?.addEventListener("click", () => {
                    if (recorder.state === "recording") recorder.stop();
                });

            document.getElementById("patriodxVoiceCancel")
                ?.addEventListener("click", cancelPATRIODXVoiceRecording);
        }

        window.patriodxVoiceTimer = setInterval(() => {
            window.patriodxVoiceSeconds++;

            const timer = document.getElementById("patriodxVoiceTimer");

            if (timer) {
                const minutes = Math.floor(
                    window.patriodxVoiceSeconds / 60
                );
                const seconds = String(
                    window.patriodxVoiceSeconds % 60
                ).padStart(2, "0");

                timer.textContent = \`Recording \${minutes}:\${seconds}\`;
            }

            if (window.patriodxVoiceSeconds >= 120 &&
                recorder.state === "recording") {
                recorder.stop();
            }
        }, 1000);

    } catch (error) {
        console.error("Microphone access failed:", error);

        releasePATRIODXVoiceStream();

        if (microphone) microphone.disabled = false;

        showPATRIODXToast(
            "Please allow microphone access to record a voice note.",
            "warning"
        );
    }
}

/* Voice recording controls are inserted into the existing composer. */
(function setupPATRIODXVoiceControls() {
    if (!messageForm || !messageInput) return;
    if (document.getElementById("patriodxVoiceButton")) return;

    const microphone = document.createElement("button");
    microphone.type = "button";
    microphone.id = "patriodxVoiceButton";
    microphone.className = "patriodx-voice-button";
    microphone.setAttribute("aria-label", "Record voice note");
    microphone.title = "Record voice note";
    microphone.innerHTML = '<i data-lucide="mic"></i>';

    const panel = document.createElement("div");
    panel.id = "patriodxVoicePanel";
    panel.className = "patriodx-voice-panel";
    panel.hidden = true;

    messageForm.insertBefore(microphone, messageInput);
    messageForm.insertAdjacentElement("beforebegin", panel);

    microphone.addEventListener(
        "click",
        startPATRIODXVoiceRecording
    );

    if (typeof lucide !== "undefined") lucide.createIcons();
})();

`;

replaceOnce(
    "async function getMessageAttachmentUrl(path) {",
    voiceHelpers + "\\nasync function getMessageAttachmentUrl(path) {",
    "Voice recording, eligibility, upload and send helpers"
);

/* ---------------------------------------------------------
   2. MESSAGE LOADING: AUDIO PLACEHOLDER
--------------------------------------------------------- */

const oldAttachmentBlock = \`        if (message.attachment_url) {
            if (cachedAttachment) {
                attachmentHTML = \`
                    <a href="\${safe(cachedAttachment)}"
                       target="_blank"
                       rel="noopener noreferrer">
                        <img class="patriodx-attachment-preview"
                             src="\${safe(cachedAttachment)}"
                             alt="Image attachment"
                             loading="lazy">
                    </a>
                \`;
            } else {
                attachmentHTML = \`
                    <div class="patriodx-attachment-loading"
                         data-attachment-for="\${safe(message.id)}">
                    </div>
                \`;
            }
        }\`;

const newAttachmentBlock = \`        if (message.attachment_url) {
            if (message.message_type === "voice") {
                attachmentHTML = cachedAttachment
                    ? createPATRIODXVoicePlayer(cachedAttachment)
                    : \`
                        <div class="patriodx-voice-loading"
                             data-voice-for="\${safe(message.id)}">
                            Loading voice note…
                        </div>
                    \`;
            } else if (cachedAttachment) {
                attachmentHTML = \`
                    <a href="\${safe(cachedAttachment)}"
                       target="_blank"
                       rel="noopener noreferrer">
                        <img class="patriodx-attachment-preview"
                             src="\${safe(cachedAttachment)}"
                             alt="Image attachment"
                             loading="lazy">
                    </a>
                \`;
            } else {
                attachmentHTML = \`
                    <div class="patriodx-attachment-loading"
                         data-attachment-for="\${safe(message.id)}">
                    </div>
                \`;
            }
        }\`;

replaceOnce(
    oldAttachmentBlock,
    newAttachmentBlock,
    "Voice player placeholder in message history"
);

/* ---------------------------------------------------------
   3. MESSAGE LOADING: SIGNED URL RESOLUTION
--------------------------------------------------------- */

replaceOnce(
\`                    const url = await getMessageAttachmentUrl(
                        message.attachment_url
                    );\`,
\`                    const url = message.message_type === "voice"
                        ? await getPATRIODXVoiceUrl(message.attachment_url)
                        : await getMessageAttachmentUrl(message.attachment_url);\`,
    "Resolve voice and image URLs from their correct buckets"
);

replaceOnce(
\`                    const placeholder = row?.querySelector(
                        \`[data-attachment-for="\${CSS.escape(String(message.id))}"]\`
                    );

                    if (placeholder) {
                        placeholder.outerHTML = \`
                            <a href="\${safe(url)}"
                               target="_blank"
                               rel="noopener noreferrer">
                                <img class="patriodx-attachment-preview"
                                     src="\${safe(url)}"
                                     alt="Image attachment"
                                     loading="lazy">
                            </a>
                        \`;
                    }\`,
\`                    if (message.message_type === "voice") {
                        const voicePlaceholder = row?.querySelector(
                            \`[data-voice-for="\${CSS.escape(String(message.id))}"]\`
                        );

                        if (voicePlaceholder) {
                            voicePlaceholder.outerHTML =
                                createPATRIODXVoicePlayer(url);
                        }
                    } else {
                        const placeholder = row?.querySelector(
                            \`[data-attachment-for="\${CSS.escape(String(message.id))}"]\`
                        );

                        if (placeholder) {
                            placeholder.outerHTML = \`
                                <a href="\${safe(url)}"
                                   target="_blank"
                                   rel="noopener noreferrer">
                                    <img class="patriodx-attachment-preview"
                                         src="\${safe(url)}"
                                         alt="Image attachment"
                                         loading="lazy">
                                </a>
                            \`;
                        }
                    }\`,
    "Render signed voice players without changing image attachments"
);

/* ---------------------------------------------------------
   4. MESSAGE DELETION
--------------------------------------------------------- */

replaceOnce(
'.select("id, sender_id, attachment_url, conversation_id")',
'.select("id, sender_id, attachment_url, conversation_id, message_type")',
    "Read message type before deleting attachment"
);

replaceOnce(
\`        const { error: storageError } = await supabaseClient.storage
            .from("message-attachments")
            .remove([message.attachment_url]);\`,
\`        const bucket = message.message_type === "voice"
            ? "message-voice-notes"
            : "message-attachments";

        const { error: storageError } = await supabaseClient.storage
            .from(bucket)
            .remove([message.attachment_url]);\`,
    "Delete voice notes from their own storage bucket"
);

/* ---------------------------------------------------------
   5. REALTIME INSERT RENDERING
--------------------------------------------------------- */

replaceOnce(
\`                        message.content
    ? renderPATRIODXMessageContent(message)
    : ""
                        }\`,
\`                        \${
                            message.message_type === "voice"
                                ? \`<div class="patriodx-voice-loading" data-voice-for="\${safe(message.id)}">Loading voice note…</div>\`
                                : message.content
                                    ? renderPATRIODXMessageContent(message)
                                    : ""
                        }\`,
    "Render voice placeholder in realtime messages"
);

replaceOnce(
\`                messageList.appendChild(row);
                messageList.scrollTop = messageList.scrollHeight;

                // Load this message's reactions in the background.\`,
\`                messageList.appendChild(row);
                messageList.scrollTop = messageList.scrollHeight;

                if (message.message_type === "voice" && message.attachment_url) {
                    void getPATRIODXVoiceUrl(message.attachment_url)
                        .then(url => {
                            if (
                                !url ||
                                activeConversationId !== conversationId ||
                                !row.isConnected
                            ) return;

                            const placeholder = row.querySelector(
                                \`[data-voice-for="\${CSS.escape(String(message.id))}"]\`
                            );

                            if (placeholder) {
                                placeholder.outerHTML =
                                    createPATRIODXVoicePlayer(url);
                            }
                        })
                        .catch(error => {
                            console.error("Could not load realtime voice note:", error);
                        });
                }

                // Load this message's reactions in the background.\`,
    "Load voice player for realtime messages"
);

/* ---------------------------------------------------------
   6. CLEANUP WHEN LEAVING OR SWITCHING CHATS
--------------------------------------------------------- */

replaceOnce(
\`activeConversationId = null;\`,
\`if (typeof cancelPATRIODXVoiceRecording === "function") {
    cancelPATRIODXVoiceRecording();
}
activeConversationId = null;\`,
    "Release microphone when conversation is cleared"
);

// The source contains three separate conversation-clear paths.
// Patch the other two without changing their existing logic.
const clearLine = "activeConversationId = null;";
let count = 0;
let cursor = 0;

while ((cursor = s.indexOf(clearLine, cursor)) !== -1) {
    count++;
    cursor += clearLine.length;
}

if (count !== 2) {
    throw new Error(
        \`STOP: Expected two remaining conversation-clear paths, found \${count}.\`
    );
}

s = s.replace(
    /(?<!cancelPATRIODXVoiceRecording\\(\\);\\n)activeConversationId = null;/g,
    "if (typeof cancelPATRIODXVoiceRecording === \\"function\\") {\\n    cancelPATRIODXVoiceRecording();\\n}\\nactiveConversationId = null;"
);

replaceOnce(
\`activeConversationId = conversationId;
messageInput.disabled = false;\`,
\`if (
    activeConversationId &&
    String(activeConversationId) !== String(conversationId) &&
    typeof cancelPATRIODXVoiceRecording === "function"
) {
    cancelPATRIODXVoiceRecording();
}

activeConversationId = conversationId;
messageInput.disabled = false;\`,
    "Stop recording when switching conversations"
);

/* ---------------------------------------------------------
   7. WRITE ONLY AFTER ALL SOURCE CHECKS PASS
--------------------------------------------------------- */

fs.writeFileSync(file, s, "utf8");
console.log("\\nVoice-note JavaScript patch completed.");
