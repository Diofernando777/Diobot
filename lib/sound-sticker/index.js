'use strict';

// Asigna los binarios multiplataforma ANTES de cargar ./media/ffmpeg
process.env.FFMPEG_PATH = require('ffmpeg-static');
process.env.FFPROBE_PATH = require('ffprobe-static').path;

const { proto } = require('baileys');
const { installStickerAudioPatch } = require('./sticker-audio-patch');
const { loadConfig } = require('./config');
const { handleStickerCommand } = require('./handlers');
const { createQueue } = require('./queue');
const { UserError, userMessageFor } = require('./errors');
const { createTtlCache } = require('./ttl-cache');
const { assertFfmpegReady, setProcessTimeout } = require('./media/ffmpeg');
const { log } = require('./logger');

installStickerAudioPatch(proto);

const config = loadConfig({
    ...process.env,
    MAX_PARALLEL_JOBS: process.env.MAX_PARALLEL_JOBS || '1',
    MAX_SECONDS: process.env.MAX_SECONDS || '25'
});

setProcessTimeout(config.ffmpegTimeoutMs);
assertFfmpegReady()
    .then((ver) => log('START', `SoundSticker listo (${ver})`))
    .catch((err) => log('ERR', `SoundSticker advertencia FFmpeg: ${err.message}`));

const queue = createQueue(config.maxParallelJobs);
const sentCache = createTtlCache({ maxEntries: 300, ttlMs: 60 * 60_000 });

function wrapSocket(sock) {
    return {
        waitForOpen: async () => sock,
        rememberSent: (id, message) => {
            if (id && message) sentCache.set(id, message);
        }
    };
}

function extractVideo(content) {
    const wrappers = ['ephemeralMessage', 'documentWithCaptionMessage', 'associatedChildMessage'];
    let current = content;
    for (let depth = 0; current && depth <= 5; depth++) {
        if (current.videoMessage) return current.videoMessage;
        const next = wrappers.map((k) => current[k]).find(Boolean);
        current = next && next.message;
    }
    return null;
}

/**
 * Busca el video en el mensaje actual o en el mensaje citado (reply).
 * Devuelve { targetMsg, video } listo para downloadMediaMessage.
 */
function resolveTargetVideo(msg) {
    const directVideo = extractVideo(msg?.message);
    if (directVideo) return { targetMsg: msg, video: directVideo };

    const quoted = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const quotedVideo = extractVideo(quoted);
    if (quotedVideo) {
        const ctx = msg.message.extendedTextMessage.contextInfo;
        const targetMsg = {
            key: {
                remoteJid: msg.key.remoteJid,
                fromMe: false,
                id: ctx.stanzaId,
                participant: ctx.participant
            },
            message: quoted
        };
        return { targetMsg, video: quotedVideo };
    }
    return null;
}

async function processSoundSticker(sock, msg) {
    const found = resolveTargetVideo(msg);
    if (!found) {
        await sock.sendMessage(
            msg.key.remoteJid,
            { text: 'Envía un video con *!a* en la descripción o responde *!a* a un video.' },
            { quoted: msg }
        );
        return;
    }

    const connection = wrapSocket(sock);
    return queue.run(async () => {
        try {
            // Pasamos msg original para que responda (quote) al mensaje del usuario,
            // pero le inyectamos el video encontrado si venía citado
            await handleStickerCommand({ connection, config }, found.targetMsg, found.video);
        } catch (error) {
            const replyText = error instanceof UserError ? error.message : userMessageFor(error);
            log('ERR', `SoundSticker falló: ${error.message}`);
            await sock.sendMessage(msg.key.remoteJid, { text: replyText }, { quoted: msg });
        }
    });
}

module.exports = { processSoundSticker, sentCache };