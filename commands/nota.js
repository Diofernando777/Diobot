const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer');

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

    const cacheDir = path.join(__dirname, '..', '.cache', 'puppeteer', 'chrome');
    if (fs.existsSync(cacheDir)) {
        const versions = fs.readdirSync(cacheDir);
        for (const v of versions) {
            const chromeBin = path.join(cacheDir, v, 'chrome-linux64', 'chrome');
            if (fs.existsSync(chromeBin)) return chromeBin;
        }
    }

    return process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
}

// ... dentro de ejecutarNota / ejecutarBana / etc., reemplaza el puppeteer.launch por:
const browser = await puppeteer.launch({
    executablePath: getBrowserPath(),
    headless: true,
    args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-zygote',
        '--single-process'
    ]
});

async function ejecutarNota(sock, msg, content, from) {
    let browser;
    try {
        browser = await puppeteer.launch({
            executablePath: getBrowserPath(),
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu'
            ]
        });
        const page = await browser.newPage();
        
        const htmlPath = path.join(__dirname, '../assets/paginas/notas/nota.html');
        const textoParam = encodeURIComponent(content.slice(5).trim());
        const fileUrl = pathToFileURL(htmlPath).href;
        const url = `${fileUrl}?texto=${textoParam}`;

        await page.goto(url, { waitUntil: 'networkidle0' });
        await page.setViewport({ width: 400, height: 400 });
        
        const screenshot = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
        await browser.close();

        // Convertir Uint8Array de Puppeteer moderno a Buffer nativo de Node para Baileys v7
        const imageBuffer = Buffer.from(screenshot);

        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
    } catch (e) {
        if (browser) await browser.close();
        console.error("❌ ERROR NOTA:", e);
        await sock.sendMessage(from, { text: "Fallo épicamente la nota" });
    }
}

module.exports = { ejecutarNota };