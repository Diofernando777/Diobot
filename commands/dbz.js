// commands/dbz.js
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

    const linuxPaths = [
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome'
    ];
    return linuxPaths.find(p => fs.existsSync(p)) || process.env.PUPPETEER_EXECUTABLE_PATH;
}

async function ejecutarDbz(sock, msg, content, from) {
    let browser;
    try {
        const texto = content.replace(/^dbz/i, "").trim();

        browser = await puppeteer.launch({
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
        const page = await browser.newPage();
        
        const dbzHtmlPath = path.join(__dirname, '..', 'assets', 'paginas', 'dbz', 'index.html');
        const fileUrl = pathToFileURL(dbzHtmlPath).href;
        const url = `${fileUrl}?texto=${encodeURIComponent(texto)}`;
        
        await page.goto(url, { waitUntil: 'networkidle0' });
        await page.setViewport({ width: 853, height: 480 });
        
        const screenshot = await page.screenshot({ 
            clip: { x: 0, y: 0, width: 853, height: 480 } 
        });
        
        await browser.close();

        const imageBuffer = Buffer.from(screenshot);
        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
    } catch (e) { 
        if (browser) await browser.close();
        console.error("Error en DBZ:", e);
        await sock.sendMessage(from, { text: "Padre Ball murio" }); 
    }
}

module.exports = { ejecutarDbz };