'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const baileys = require('baileys');

const {
    downloadMediaMessage,
    prepareWAMessageMedia,
    generateWAMessageFromContent
} = baileys;

const proto = baileys.proto || baileys.WAProto;

const STICKER_SIZE = 512;
const MAX_STICKER_BYTES = 490 * 1024;
const MAX_SECONDS = 15;
const MAX_FRAMES = 180;
const AUDIO_KBPS = 32;
const AUDIO_LEAD_MS = 100;
const AUDIO_MIMETYPE = 'audio/ogg; codecs=opus';

// Campo 26 del StickerMessage (wire type 2 = length-delimited -> (26 << 3) | 2 = 210)
const STICKER_AUDIO_TAG = (26 << 3) | 2;
const pendingAudio = new Map();

function instalarParcheProtobuf() {
    const StickerMessage = proto?.Message?.StickerMessage;
    if (!StickerMessage) {
        console.error('[STICKER-AUDIO] No se encontró proto.Message.StickerMessage en baileys');
        return;
    }
    if (StickerMessage.encode.__patchedSoundSticker) return;

    const originalEncode = StickerMessage.encode;
    const patchedEncode = function (message, writer) {
        const res = originalEncode.call(this, message, writer);
        try {
            if (message && message.fileSha256) {
                const key = Buffer.from(message.fileSha256).toString('base64');
                const audioBytes = pendingAudio.get(key);
                if (audioBytes) {
                    res.uint32(STICKER_AUDIO_TAG).bytes(audioBytes);
                }
            }
        } catch (err) {
            console.error('[STICKER-AUDIO] Error al adjuntar campo 26:', err.message);
        }
        return res;
    };
    patchedEncode.__patchedSoundSticker = true;
    StickerMessage.encode = patchedEncode;
    console.log('[STICKER-AUDIO] Parche protobuf instalado correctamente.');
}

instalarParcheProtobuf();

const FPS_LADDER = [15, 12, 10, 8, 6, 5];
const QUALITY_LADDER = [75, 60, 45, 30, 20, 12, 6, 2];

let isBusy = false;

function runFfmpeg(args, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { timeout: timeoutMs }, (err, stdout, stderr) => {
            if (err) return reject(new Error(stderr?.toString() || err.message));
            resolve({ stdout, stderr });
        });
    });
}

function runFfmpegBuffer(args, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
            timeout: timeoutMs,
            encoding: 'buffer',
            maxBuffer: 10 * 1024 * 1024
        }, (err, stdout, stderr) => {
            if (err) return reject(new Error(stderr?.toString() || err.message));
            resolve(stdout);
        });
    });
}

function probeVideo(inputPath) {
    return new Promise((resolve) => {
        execFile(ffmpegPath, ['-hide_banner', '-i', inputPath], { timeout: 20000 }, (_err, _stdout, stderr) => {
            const info = (stderr || '').toString();
            const durMatch = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
            const duration = durMatch
                ? parseInt(durMatch[1], 10) * 3600 + parseInt(durMatch[2], 10) * 60 + parseFloat(durMatch[3])
                : 0;
            const hasAudio = /Stream #\d+:\d+.*Audio:/i.test(info);
            resolve({ duration, hasAudio });
        });
    });
}

function stickerFilter(fps) {
    return `fps=${fps},scale=${STICKER_SIZE}:${STICKER_SIZE}:force_original_aspect_ratio=decrease,` +
        `format=rgba,pad=${STICKER_SIZE}:${STICKER_SIZE}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
}

async function encodeWebp(input, output, { fps, quality, duration }) {
    await runFfmpeg([
        '-t', duration.toFixed(3), '-i', input,
        '-an', '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(quality),
        '-compression_level', '4',
        '-vf', stickerFilter(fps), '-loop', '0', output
    ]);
    return fs.statSync(output).size;
}

async function convertToSticker(input, output, duration) {
    if (duration <= 6) {
        const bytes = await encodeWebp(input, output, { fps: 15, quality: 50, duration });
        if (bytes <= MAX_STICKER_BYTES) return bytes;
    }

    const allowedFps = FPS_LADDER.filter(fps => fps * duration <= MAX_FRAMES);
    const fpsOptions = allowedFps.length ? allowedFps : [5];

    let bestBytes = Infinity;
    for (const fps of fpsOptions) {
        for (const quality of QUALITY_LADDER) {
            const bytes = await encodeWebp(input, output, { fps, quality, duration });
            bestBytes = bytes;
            if (bytes <= MAX_STICKER_BYTES) return bytes;
            if (quality <= 12) break;
        }
    }
    return bestBytes;
}

async function extractAudio(input, output, duration) {
    const seconds = duration.toFixed(3);
    const wav = `${output}.wav`;
    try {
        await runFfmpeg([
            ...(AUDIO_LEAD_MS > 0 ? ['-ss', (AUDIO_LEAD_MS / 1000).toFixed(3)] : []),
            '-i', input, '-vn', '-map', '0:a:0',
            '-af', `aresample=48000:first_pts=0,apad=whole_dur=${seconds}`,
            '-ac', '1', '-c:a', 'pcm_s16le', '-t', seconds, wav
        ]);
        await runFfmpeg([
            '-i', wav, '-c:a', 'libopus', '-b:a', `${AUDIO_KBPS}k`, '-map_metadata', '-1', output
        ]);
    } finally {
        fs.rmSync(wav, { force: true });
    }
}

async function computeWaveform(oggPath) {
    const pcm = await runFfmpegBuffer(['-i', oggPath, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', '-']);
    const bars = 64;
    const samples = Math.floor(pcm.length / 2);
    const levels = new Array(bars).fill(0);
    if (samples === 0) return Uint8Array.from(levels);

    const perBar = Math.max(1, Math.floor(samples / bars));
    for (let bar = 0; bar < bars; bar++) {
        const from = bar * perBar;
        const to = Math.min(samples, from + perBar);
        let sum = 0;
        for (let i = from; i < to; i++) sum += Math.abs(pcm.readInt16LE(i * 2));
        levels[bar] = to > from ? sum / (to - from) : 0;
    }
    const peak = Math.max(...levels) || 1;
    return Uint8Array.from(levels.map(v => Math.round((v / peak) * 100)));
}

function ownJidFor(sock, chatJid) {
    const me = sock.user || {};
    return chatJid.endsWith('@lid') && me.lid ? me.lid : me.id;
}

function extraerMensajeVideo(msg) {
    if (msg.message?.videoMessage) {
        return { targetMsg: msg, videoMsg: msg.message.videoMessage };
    }
    const quoted = msg.message?.extendedTextMessage?.contextInfo;
    if (quoted?.quotedMessage?.videoMessage) {
        return {
            targetMsg: {
                key: {
                    remoteJid: msg.key.remoteJid,
                    id: quoted.stanzaId,
                    participant: quoted.participant
                },
                message: quoted.quotedMessage
            },
            videoMsg: quoted.quotedMessage.videoMessage
        };
    }
    return null;
}

async function ejecutarStickerAudio(sock, msg, from) {
    const videoInfo = extraerMensajeVideo(msg);
    if (!videoInfo) {
        await sock.sendMessage(from, { text: "Envía un video con el texto `stickera` o responde `stickera` a un video con sonido." }, { quoted: msg }).catch(() => {});
        return;
    }

    if (videoInfo.videoMsg.gifPlayback) {
        await sock.sendMessage(from, { text: "Los GIFs no tienen pista de audio. Envía un video con sonido." }, { quoted: msg }).catch(() => {});
        return;
    }

    if (isBusy) {
        await sock.sendMessage(from, { text: "Ya estoy procesando otro sticker con sonido, espera unos segundos." }, { quoted: msg }).catch(() => {});
        return;
    }

    isBusy = true;
    const jobId = crypto.randomBytes(6).toString('hex');
    const tmpDir = path.join(os.tmpdir(), `diobot-ss-${jobId}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    const inputPath = path.join(tmpDir, 'input.mp4');
    const webpPath = path.join(tmpDir, 'sticker.webp');
    const oggPath = path.join(tmpDir, 'audio.ogg');

    try {
        console.log('[STICKER-AUDIO] 1. Descargando video...');
        const videoBuffer = await downloadMediaMessage(
            videoInfo.targetMsg,
            'buffer',
            {},
            { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        );
        fs.writeFileSync(inputPath, videoBuffer);

        console.log('[STICKER-AUDIO] 2. Analizando y convirtiendo con FFmpeg...');
        const { duration, hasAudio } = await probeVideo(inputPath);
        if (!hasAudio) {
            await sock.sendMessage(from, { text: "Ese video no tiene pista de audio." }, { quoted: msg }).catch(() => {});
            return;
        }
        if (!duration || duration < 0.2) {
            await sock.sendMessage(from, { text: "No se pudo leer la duración del video." }, { quoted: msg }).catch(() => {});
            return;
        }

        const clipDuration = Math.min(duration, MAX_SECONDS);
        const wholeSeconds = Math.max(1, Math.round(clipDuration));

        const stickerBytes = await convertToSticker(inputPath, webpPath, clipDuration);
        if (stickerBytes > MAX_STICKER_BYTES) {
            await sock.sendMessage(from, { text: "El video tiene demasiado movimiento y supera los 500 KB incluso comprimido. Prueba con un clip más corto." }, { quoted: msg }).catch(() => {});
            return;
        }

        await extractAudio(inputPath, oggPath, clipDuration);
        const waveform = await computeWaveform(oggPath);

        console.log('[STICKER-AUDIO] 3. Subiendo audio y sticker a WhatsApp...');
        const [uploadedAudio, uploadedSticker] = await Promise.all([
            prepareWAMessageMedia({ audio: fs.readFileSync(oggPath), mimetype: AUDIO_MIMETYPE, seconds: wholeSeconds }, { upload: sock.waUploadToServer }),
            prepareWAMessageMedia({ sticker: fs.readFileSync(webpPath), isAnimated: true }, { upload: sock.waUploadToServer })
        ]);

        const audio = uploadedAudio.audioMessage;
        const audioMessageBytes = proto.Message.AudioMessage.encode(proto.Message.AudioMessage.create({
            url: audio.url,
            mimetype: AUDIO_MIMETYPE,
            fileSha256: audio.fileSha256,
            fileLength: audio.fileLength,
            seconds: wholeSeconds,
            ptt: true,
            mediaKey: audio.mediaKey,
            fileEncSha256: audio.fileEncSha256,
            directPath: audio.directPath,
            mediaKeyTimestamp: audio.mediaKeyTimestamp || Math.floor(Date.now() / 1000),
            waveform
        })).finish();

        const sticker = uploadedSticker.stickerMessage;
        sticker.isAnimated = true;
        sticker.width = STICKER_SIZE;
        sticker.height = STICKER_SIZE;

        // Registrar el audio vinculado al fileSha256 durante 1 hora
        const shaKey = Buffer.from(sticker.fileSha256).toString('base64');
        pendingAudio.set(shaKey, audioMessageBytes);
        setTimeout(() => pendingAudio.delete(shaKey), 60 * 60 * 1000).unref?.();

        const waMsg = generateWAMessageFromContent(
            from,
            { stickerMessage: sticker },
            { quoted: msg, userJid: ownJidFor(sock, from) }
        );

        const baseLen = proto.Message.encode({ stickerMessage: { ...sticker, fileSha256: Buffer.alloc(32) } }).finish().length;
        const patchedLen = proto.Message.encode(waMsg.message).finish().length;
        console.log(`[STICKER-AUDIO] 4. Verificación protobuf -> base: ${baseLen}B | con audio: ${patchedLen}B (+${patchedLen - baseLen}B)`);

        await sock.relayMessage(from, waMsg.message, { messageId: waMsg.key.id });
        console.log('[STICKER-AUDIO] 5. Enviado correctamente.');
    } catch (error) {
        console.error('[STICKER-AUDIO] Error:', error?.message || error);
        const isClosed = String(error?.message || error).includes('Connection Closed') || error?.output?.statusCode === 428;
        if (!isClosed) {
            await sock.sendMessage(from, { text: "Ocurrió un error al crear el sticker con sonido." }, { quoted: msg }).catch(() => {});
        }
    } finally {
        isBusy = false;
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

module.exports = { ejecutarStickerAudio };