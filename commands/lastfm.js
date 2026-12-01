const fs = require('fs');
const mongoose = require('mongoose');
const { createCanvas, loadImage } = require('canvas');
const puppeteer = require('puppeteer');

const FETCH_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
};

const PERIOD_MAP = {
    '1month': 'LAST_30_DAYS',
    '12month': 'LAST_365_DAYS',
    'overall': 'ALL'
};

const userLastFmSchema = new mongoose.Schema({
    userId: { type: String, required: true, unique: true },
    lastfmUsername: { type: String, required: true }
}, { 
    collection: 'lastfm'
});

const UserLastFm = mongoose.models.UserLastFm || mongoose.model('UserLastFm', userLastFmSchema);

function getBrowserPath() {
    if (process.platform === 'win32') {
        const winPaths = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
        ];
        return winPaths.find(p => fs.existsSync(p));
    }

    const linuxPaths = [
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome'
    ];
    return linuxPaths.find(p => fs.existsSync(p)) || process.env.PUPPETEER_EXECUTABLE_PATH;
}

async function abrirNavegador() {
    return puppeteer.launch({
        executablePath: getBrowserPath(),
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-software-rasterizer',
            '--disable-extensions',
            '--renderer-process-limit=1',
            '--js-flags=--max-old-space-size=128'
        ]
    });
}

function upscaleLastFmImage(url) {
    if (!url) return '';
    return url
        .replace(/\/i\/u\/[a-zA-Z0-9]+\//, '/i/u/300x300/')
        .replace(/\/i\/u\/avatar[0-9]+s\//, '/i/u/300x300/');
}

async function descargarBuffer(url) {
    if (!url) return null;
    try {
        const res = await fetch(url, { headers: FETCH_HEADERS });
        if (!res.ok) return null;
        const arrayBuffer = await res.arrayBuffer();
        return Buffer.from(arrayBuffer);
    } catch (e) {
        return null;
    }
}

async function obtenerUltimaPista(username) {
    let browser;
    try {
        browser = await abrirNavegador();
        const page = await browser.newPage();
        await page.setUserAgent(FETCH_HEADERS['User-Agent']);

        await page.setRequestInterception(true);
        page.on('request', (req) => {
            const type = req.resourceType();
            if (['stylesheet', 'font', 'media'].includes(type)) {
                req.abort();
            } else {
                req.continue();
            }
        });

        const url = `https://www.last.fm/user/${encodeURIComponent(username)}`;
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForSelector('tr.chartlist-row', { timeout: 15000 });

        const data = await page.evaluate(() => {
            const row = document.querySelector('tr.chartlist-row');
            if (!row) return null;

            const nowPlaying = row.classList.contains('chartlist-row--now-scrobbling');
            const trackEl = row.querySelector('.chartlist-name a');
            const artistEl = row.querySelector('.chartlist-artist a');
            const imgEl = row.querySelector('.chartlist-image img');

            return {
                titulo: trackEl ? (trackEl.getAttribute('title') || trackEl.textContent.trim()) : '',
                artista: artistEl ? (artistEl.getAttribute('title') || artistEl.textContent.trim()) : '',
                image: imgEl ? (imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '') : '',
                nowPlaying
            };
        });

        await browser.close();

        if (!data || !data.titulo || !data.artista) return null;

        let imageUrl = upscaleLastFmImage(data.image);
        if (!imageUrl.startsWith('http') || imageUrl.includes('2a96cbd8b46e442fc41c2b86b821562f') || imageUrl.includes('c6f59c1e5e7240a4c0d427abd71f3dbb')) {
            imageUrl = '';
        }

        return {
            artista: data.artista,
            titulo: data.titulo,
            album: '',
            nowPlaying: data.nowPlaying,
            image: imageUrl
        };
    } catch (e) {
        if (browser) await browser.close();
        console.error("Error obteniendo última pista con Puppeteer:", e.message);
        return null;
    }
}

async function obtenerTopAlbumsWeb(username, periodKey, limit = 25) {
    let browser;
    try {
        browser = await abrirNavegador();
        const page = await browser.newPage();
        await page.setUserAgent(FETCH_HEADERS['User-Agent']);

        await page.setRequestInterception(true);
        page.on('request', (req) => {
            if (['font', 'media'].includes(req.resourceType())) {
                req.abort();
            } else {
                req.continue();
            }
        });

        const datePreset = PERIOD_MAP[periodKey] || 'LAST_30_DAYS';
        const url = `https://www.last.fm/user/${encodeURIComponent(username)}/library/albums?date_preset=${datePreset}`;
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        await page.waitForSelector('table.chartlist tr.chartlist-row, .chartlist-row', { timeout: 20000 });

        const rawAlbums = await page.evaluate((maxItems) => {
            const rows = Array.from(document.querySelectorAll('tr.chartlist-row')).slice(0, maxItems);
            return rows.map(row => {
                const nameEl = row.querySelector('.chartlist-name a');
                const imgEl = row.querySelector('.chartlist-image img, .cover-art img');
                const src = imgEl ? (imgEl.getAttribute('src') || imgEl.getAttribute('data-src') || '') : '';
                return {
                    name: nameEl ? (nameEl.getAttribute('title') || nameEl.textContent.trim()) : 'Álbum',
                    image: src
                };
            });
        }, limit);

        await browser.close();
        console.log(`DEBUG LASTFM ALBUMS [${username}]: encontrados ${rawAlbums.length} álbumes`);

        return rawAlbums.map(a => {
            let imageUrl = upscaleLastFmImage(a.image);
            if (!imageUrl.startsWith('http') || imageUrl.includes('c6f59c1e5e7240a4c0d427abd71f3dbb') || imageUrl.includes('2a96cbd8b46e442fc41c2b86b821562f')) {
                imageUrl = '';
            }
            return { name: a.name, imageUrl };
        });
    } catch (e) {
        if (browser) await browser.close();
        console.error("Error obteniendo top albums:", e.message);
        return [];
    }
}

async function obtenerTopArtistsWeb(username) {
    let browser;
    try {
        browser = await abrirNavegador();
        const page = await browser.newPage();
        await page.setUserAgent(FETCH_HEADERS['User-Agent']);

        await page.setRequestInterception(true);
        page.on('request', (req) => {
            if (['stylesheet', 'font', 'media', 'image'].includes(req.resourceType())) {
                req.abort();
            } else {
                req.continue();
            }
        });

        const url = `https://www.last.fm/user/${encodeURIComponent(username)}/library/artists?date_preset=ALL`;
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForSelector('tr.chartlist-row', { timeout: 15000 });

        const artists = await page.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('tr.chartlist-row')).slice(0, 50);
            return rows
                .map(row => {
                    const nameEl = row.querySelector('.chartlist-name a');
                    return nameEl ? (nameEl.getAttribute('title') || nameEl.textContent.trim()) : '';
                })
                .filter(Boolean);
        });

        await browser.close();
        return artists;
    } catch (e) {
        if (browser) await browser.close();
        console.error("Error obteniendo top artists:", e.message);
        return [];
    }
}

async function enviarRespuestaPista(sock, from, username, pista) {
    let texto = pista.nowPlaying 
        ? `🎧 *${username} está escuchando ahora mismo:*\n\n` 
        : `🎵 *Última reproducción de ${username}:*\n\n`;

    texto += `🎤 *Artista:* ${pista.artista}\n` +
             `🎼 *Canción:* ${pista.titulo}`;

    const imgBuffer = await descargarBuffer(pista.image);
    if (imgBuffer) {
        await sock.sendMessage(from, { image: imgBuffer, caption: texto });
    } else {
        await sock.sendMessage(from, { text: texto });
    }
}

async function handleSetCommand(sock, msg, msgText, from, senderId) {
    const lastfmUsername = msgText.replace(/^-set/i, '').trim();
    if (!lastfmUsername) {
        await sock.sendMessage(from, { text: "Por favor ingresa tu usuario. Ejemplo: `-set tu_usuario`" });
        return;
    }
    try {
        await UserLastFm.findOneAndUpdate(
            { userId: senderId },
            { lastfmUsername: lastfmUsername },
            { upsert: true, returnDocument: 'after' }
        );
        await sock.sendMessage(from, { text: `Tu usuario de Last.fm quedó vinculado como: *${lastfmUsername}*` });
    } catch (error) {
        console.error("Error guardando en MongoDB:", error);
        await sock.sendMessage(from, { text: "Hubo un error al guardar tu usuario en la base de datos." });
    }
}

async function handleFmCommand(sock, msg, msgText, from, senderId) {
    try {
        let targetUserId = senderId;
        let queryExtra = msgText.replace(/^-fm/i, '').trim();

        const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid;
        if (mentionedJids && mentionedJids.length > 0) {
            targetUserId = mentionedJids[0];
        } else if (queryExtra) {
            const escaped = queryExtra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const registroPorNombre = await UserLastFm.findOne({ 
                lastfmUsername: new RegExp(`^${escaped}$`, 'i')
            });
            if (registroPorNombre) {
                targetUserId = registroPorNombre.userId;
            } else {
                const pista = await obtenerUltimaPista(queryExtra);
                if (!pista) {
                    await sock.sendMessage(from, { text: `No se encontró información de Last.fm para el usuario *${queryExtra}*.` });
                    return;
                }
                await enviarRespuestaPista(sock, from, queryExtra, pista);
                return;
            }
        }

        const registro = await UserLastFm.findOne({ userId: targetUserId });
        if (!registro) {
            const esMencion = targetUserId !== senderId;
            const mensajeError = esMencion 
                ? "La persona que mencionaste aún no ha configurado su cuenta de Last.fm con `-set`." 
                : "Aún no has configurado tu cuenta de Last.fm.\nUsa `-set (tu_usuario)` primero.";
            
            await sock.sendMessage(from, { text: mensajeError });
            return;
        }

        const username = registro.lastfmUsername;
        const pista = await obtenerUltimaPista(username);

        if (!pista) {
            await sock.sendMessage(from, { text: `No se pudo obtener información de Last.fm para *${username}*.` });
            return;
        }

        await enviarRespuestaPista(sock, from, username, pista);
    } catch (error) {
        console.error("Error en -fm:", error);
        await sock.sendMessage(from, { text: "Ocurrió un error al consultar Last.fm." });
    }
}

async function handleNowCommand(sock, msg, from) {
    try {
        const usuariosRegistrados = await UserLastFm.find({});
        if (usuariosRegistrados.length === 0) {
            await sock.sendMessage(from, { text: "Nadie ha configurado su cuenta de Last.fm con `-set` todavía." });
            return;
        }

        let resultadosGrupo = "🎶 *Música actual en el grupo:*\n\n";
        let contador = 0;

        for (const userDoc of usuariosRegistrados) {
            const pista = await obtenerUltimaPista(userDoc.lastfmUsername);
            if (pista) {
                const estado = pista.nowPlaying ? " [En vivo]" : " [Última]";
                resultadosGrupo += `*${userDoc.lastfmUsername}*${estado}\n   └ ${pista.artista} - ${pista.titulo}\n\n`;
                contador++;
            }
        }

        if (contador === 0) {
            await sock.sendMessage(from, { text: "No se pudo obtener actividad reciente de los usuarios registrados." });
            return;
        }

        await sock.sendMessage(from, { text: resultadosGrupo });
    } catch (error) {
        console.error("Error en -now del grupo:", error);
        await sock.sendMessage(from, { text: "Ocurrió un error al consultar los scrobbles del grupo." });
    }
}

async function handleCCommand(sock, msg, msgText, from, senderId) {
    // Comando -c desactivado temporalmente
    await sock.sendMessage(from, { text: "⚠️ El comando `-c` está desactivado temporalmente." });
    return;

    /*
    try {
        let targetUserId = senderId;
        let queryExtra = msgText.replace(/^-c/i, '').trim();
        
        let period = '1month';
        let periodText = 'Últimos 30 días';

        if (queryExtra.includes('-y')) {
            period = '12month';
            periodText = 'Último año';
            queryExtra = queryExtra.replace('-y', '').trim();
        } else if (queryExtra.includes('-all')) {
            period = 'overall';
            periodText = 'De todos los tiempos';
            queryExtra = queryExtra.replace('-all', '').trim();
        }

        let gridSize = 5;
        const gridMatch = queryExtra.match(/\b([2-5])\s*x\s*\1\b/i);
        if (gridMatch) {
            gridSize = parseInt(gridMatch[1], 10);
            queryExtra = queryExtra.replace(gridMatch[0], '').trim();
        }
        const totalAlbums = gridSize * gridSize;

        const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid;
        if (mentionedJids && mentionedJids.length > 0) {
            targetUserId = mentionedJids[0];
        } else if (queryExtra) {
            const escaped = queryExtra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const registroPorNombre = await UserLastFm.findOne({ 
                lastfmUsername: new RegExp(`^${escaped}$`, 'i') 
            });
            if (registroPorNombre) {
                targetUserId = registroPorNombre.userId;
            } else {
                targetUserId = null;
            }
        }

        let username = queryExtra;
        if (targetUserId) {
            const registro = await UserLastFm.findOne({ userId: targetUserId });
            if (!registro) {
                await sock.sendMessage(from, { text: "Esa persona o tú no han configurado su cuenta con `-set`." });
                return;
            }
            username = registro.lastfmUsername;
        }

        if (!username) {
            await sock.sendMessage(from, { text: "No se pudo determinar el usuario de Last.fm." });
            return;
        }

        const albums = await obtenerTopAlbumsWeb(username, period, totalAlbums);
        if (albums.length === 0) {
            await sock.sendMessage(from, { text: `No se encontró suficiente actividad de álbumes para *${username}* en ese periodo.` });
            return;
        }

        const tileSize = 300;
        const canvasSize = gridSize * tileSize;
        const canvas = createCanvas(canvasSize, canvasSize);
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvasSize, canvasSize);

        let x = 0;
        let y = 0;

        for (let i = 0; i < albums.length && i < totalAlbums; i++) {
            const album = albums[i];
            const imgBuffer = await descargarBuffer(album.imageUrl);

            if (imgBuffer) {
                try {
                    const img = await loadImage(imgBuffer);
                    ctx.drawImage(img, x, y, tileSize, tileSize);
                } catch (err) {
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '24px sans-serif';
                    ctx.fillText(album.name.substring(0, 20), x + 20, y + 150);
                }
            } else {
                ctx.fillStyle = '#ffffff';
                ctx.font = '24px sans-serif';
                ctx.fillText(album.name.substring(0, 20), x + 20, y + 150);
            }

            x += tileSize;
            if (x >= canvasSize) {
                x = 0;
                y += tileSize;
            }
        }

        const buffer = canvas.toBuffer('image/png');

        await sock.sendMessage(from, { 
            image: buffer, 
            caption: `📊 *Top Álbumes ${gridSize}x${gridSize} (${periodText})*\n👤 Usuario: ${username}` 
        });

    } catch (error) {
        console.error("Error en -c:", error);
        await sock.sendMessage(from, { text: "Ocurrió un error al generar el chart." });
    }
    */
}

async function handleCompatCommand(sock, msg, from, senderId) {
    try {
        const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        let userA_id, userB_id;

        if (mentionedJids.length === 0) {
            await sock.sendMessage(from, { text: "Debes mencionar al menos a una persona. Ejemplos:\n`-compat @usuario1` (Tú y el mencionado)\n`-compat @usuario1 @usuario2` (Entre los dos mencionados)" });
            return;
        } else if (mentionedJids.length === 1) {
            userA_id = senderId;
            userB_id = mentionedJids[0];
        } else {
            userA_id = mentionedJids[0];
            userB_id = mentionedJids[1];
        }

        if (userA_id === userB_id) {
            await sock.sendMessage(from, { text: "No puedes medir la compatibilidad de una persona consigo misma." });
            return;
        }

        const [registroA, registroB] = await Promise.all([
            UserLastFm.findOne({ userId: userA_id }),
            UserLastFm.findOne({ userId: userB_id })
        ]);

        if (!registroA || !registroB) {
            await sock.sendMessage(from, { text: "Uno de los usuarios (o ambos) no ha configurado su cuenta de Last.fm con `-set`." });
            return;
        }

        const [artistsA, artistsB] = await Promise.all([
            obtenerTopArtistsWeb(registroA.lastfmUsername),
            obtenerTopArtistsWeb(registroB.lastfmUsername)
        ]);

        if (artistsA.length === 0 || artistsB.length === 0) {
            await sock.sendMessage(from, { text: "No se pudieron obtener los artistas de uno o ambos usuarios." });
            return;
        }

        let shared = [];
        for (let i = 0; i < artistsA.length; i++) {
            const artistName = artistsA[i];
            const indexB = artistsB.findIndex(a => a.toLowerCase() === artistName.toLowerCase());
            if (indexB !== -1) {
                shared.push({
                    name: artistName,
                    score: i + indexB
                });
            }
        }

        let percentage = Math.min(100, Math.round((shared.length / 20) * 100));

        let level = "Muy baja";
        if (percentage >= 90) level = "Súper Alta";
        else if (percentage >= 70) level = "Alta";
        else if (percentage >= 50) level = "Media";
        else if (percentage >= 30) level = "Baja";

        shared.sort((a, b) => a.score - b.score);
        const top5 = shared.slice(0, 5);

        let texto = "🎵 *Compatibilidad Musical* 🎵\n";
        texto += `👤 *${registroA.lastfmUsername}*  x  👤 *${registroB.lastfmUsername}*\n\n`;
        texto += `*Nivel:* ${level} (${percentage}%)\n\n`;

        if (top5.length > 0) {
            texto += "*Top 5 artistas en común:*\n";
            top5.forEach((a, i) => {
                texto += `*${i + 1}.* ${a.name}\n`;
            });
        } else {
            texto += "No tienen ningún artista en común.";
        }

        await sock.sendMessage(from, { text: texto });

    } catch (error) {
        console.error("Error en -compat:", error);
        await sock.sendMessage(from, { text: "Ocurrió un error al calcular la compatibilidad." });
    }
}

module.exports = {
    handleSetCommand,
    handleFmCommand,
    handleNowCommand,
    handleCCommand,
    handleCompatCommand
};