const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const fs = require('fs');
const readline = require('readline');

// ============ CONFIGURATION ============
const CONFIG = {
    port: 2525,
    hostname: 'localhost',
    maxMessageSize: 10 * 1024 * 1024,
    storageFile: 'emails.json',
    logFile: 'server.log'
};

// ============ EMAIL STORAGE ============
let emails = [];
let emailId = 1;

function loadEmails() {
    if (fs.existsSync(CONFIG.storageFile)) {
        emails = JSON.parse(fs.readFileSync(CONFIG.storageFile, 'utf-8'));
        emailId = emails.length > 0 ? Math.max(...emails. map(e => e.id)) + 1 : 1;
        log(`Loaded ${emails. length} emails from storage`);
    }
}

function saveEmails() {
    fs.writeFileSync(CONFIG.storageFile, JSON. stringify(emails, null, 2));
}

// ============ LOGGING ============
function log(message, type = 'INFO') {
    const timestamp = new Date().toISOString();
    const logMsg = `[${timestamp}] [${type}] ${message}`;
    console.log(logMsg);
    fs.appendFileSync(CONFIG.logFile, logMsg + '\n');
}

// ============ EMAIL VALIDATION ============
function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ============ SMTP SERVER ============
const server = new SMTPServer({
    name: CONFIG.hostname,
    banner: 'MTA Mail Server Ready',
    size: CONFIG.maxMessageSize,
    allowInsecureAuth: true,
    authOptional: true,
    disabledCommands:  ['STARTTLS'],

    onConnect(session, callback) {
        log(`Connection from ${session.remoteAddress}`);
        callback();
    },

    onMailFrom(address, session, callback) {
        log(`MAIL FROM: ${address. address}`);
        if (! isValidEmail(address.address)) {
            return callback(new Error('Invalid sender'));
        }
        callback();
    },

    onRcptTo(address, session, callback) {
        log(`RCPT TO: ${address.address}`);
        if (!isValidEmail(address. address)) {
            return callback(new Error('Invalid recipient'));
        }
        callback();
    },

    onData(stream, session, callback) {
        let rawEmail = '';

        stream.on('data', chunk => {
            rawEmail += chunk.toString();
        });

        stream.on('end', async () => {
            try {
                const parsed = await simpleParser(rawEmail);

                const email = {
                    id: emailId++,
                    from: parsed.from?. text || session.envelope.mailFrom. address,
                    to: parsed.to?.text || session. envelope.rcptTo.map(r => r. address).join(', '),
                    subject:  parsed.subject || '(No Subject)',
                    body: parsed. text || parsed.html || '',
                    date:  parsed.date || new Date(),
                    receivedAt: new Date().toISOString(),
                    size: rawEmail.length,
                    attachments: parsed.attachments?. map(a => ({
                        name: a.filename,
                        type: a.contentType,
                        size: a.size
                    })) || [],
                    clientIP: session.remoteAddress,
                    read: false
                };

                emails.push(email);
                saveEmails();
                log(`Email saved: ID=${email.id} From=${email.from} Subject="${email.subject}"`);
                callback();
            } catch (err) {
                log(`Parse error: ${err. message}`, 'ERROR');
                callback(new Error('Failed to process email'));
            }
        });
    },

    onClose(session) {
        log(`Connection closed: ${session.remoteAddress}`);
    }
});

server.on('error', err => log(`Server error: ${err.message}`, 'ERROR'));

// ============ CLI COMMANDS ============
function listEmails() {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║                      📬 INBOX                              ║');
    console.log('╠════════════════════════════════════════════════════════════╣');

    if (emails.length === 0) {
        console.log('║  No emails yet.                                             ║');
    } else {
        emails.forEach(e => {
            const status = e.read ?  '📭' : '📫';
            const attach = e.attachments. length > 0 ? '📎' : '';
            console.log(`║ ${status} [${e.id}] ${e.from. substring(0, 25).padEnd(25)} ${attach}`);
            console.log(`║    Subject: ${e. subject.substring(0, 45)}`);
            console. log(`║    Date: ${e.receivedAt}`);
            console. log('╟────────────────────────────────────────────────────────────╢');
        });
    }
    console.log('╚════════════════════════════════════════════════════════════╝\n');
}

function viewEmail(id) {
    const email = emails.find(e => e. id === parseInt(id));
    if (!email) {
        console.log('❌ Email not found');
        return;
    }

    email.read = true;
    saveEmails();

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(`║                    📧 EMAIL #${email.id}                           ║`);
    console.log('╠════════════════════════════════════════════════════════════╣');
    console.log(`║ From:     ${email.from}`);
    console.log(`║ To:       ${email. to}`);
    console.log(`║ Subject:  ${email.subject}`);
    console.log(`║ Date:     ${email. receivedAt}`);
    console.log(`║ Size:     ${email.size} bytes`);
    console.log(`║ Client:    ${email.clientIP}`);
    console.log('╠════════════════════════════════════════════════════════════╣');
    console.log('║ BODY:');
    console.log('╟────────────────────────────────────────────────────────────╢');
    console.log(email.body || '(empty)');

    if (email.attachments.length > 0) {
        console.log('╟────────────────────────────────────────────────────────────╢');
        console.log('║ ATTACHMENTS:');
        email.attachments.forEach(a => {
            console. log(`║  📎 ${a. name} (${a.type}, ${a.size} bytes)`);
        });
    }
    console. log('╚════════════════════════════════════════════════════════════╝\n');
}

function deleteEmail(id) {
    const index = emails.findIndex(e => e. id === parseInt(id));
    if (index === -1) {
        console. log('❌ Email not found');
        return;
    }
    emails.splice(index, 1);
    saveEmails();
    console.log(`✅ Email #${id} deleted`);
}

function showStats() {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║                    📊 SERVER STATS                         ║');
    console.log('╠════════════════════════════════════════════════════════════╣');
    console.log(`║ Total Emails:    ${emails.length}`);
    console.log(`║ Unread Emails:   ${emails.filter(e => !e. read).length}`);
    console.log(`║ Storage Used:    ${(emails.reduce((s, e) => s + e.size, 0) / 1024).toFixed(2)} KB`);
    console.log(`║ Server Uptime:   ${Math.floor(process.uptime())} seconds`);
    console.log(`║ Port:            ${CONFIG. port}`);
    console.log('╚════════════════════════════════════════════════════════════╝\n');
}

function searchEmails(query) {
    const results = emails.filter(e =>
        e.from.toLowerCase().includes(query.toLowerCase()) ||
        e.to.toLowerCase().includes(query.toLowerCase()) ||
        e.subject.toLowerCase().includes(query.toLowerCase()) ||
        e. body.toLowerCase().includes(query.toLowerCase())
    );

    console.log(`\n🔍 Found ${results.length} results for "${query}":\n`);
    results.forEach(e => {
        console.log(`  [${e.id}] ${e.from} - ${e.subject}`);
    });
    console.log('');
}

function showHelp() {
    console.log(`
╔════════════════════════════════════════════════════════════╗
║                    📧 MTA SERVER COMMANDS                  ║
╠════════════════════════════════════════════════════════════╣
║  list              - Show all emails in inbox              ║
║  view <id>         - View email by ID                      ║
║  delete <id>       - Delete email by ID                    ║
║  search <query>    - Search emails                         ║
║  stats             - Show server statistics                ║
║  clear             - Delete all emails                     ║
║  help              - Show this help                        ║
║  exit              - Stop server and exit                  ║
╚════════════════════════════════════════════════════════════╝
    `);
}

// ============ CLI INTERFACE ============
function startCLI() {
    const rl = readline.createInterface({
        input: process. stdin,
        output: process.stdout
    });

    const prompt = () => {
        rl.question('mail> ', input => {
            const [cmd, ...args] = input.trim().split(' ');

            switch (cmd) {
                case 'list':
                    listEmails();
                    break;
                case 'view':
                    viewEmail(args[0]);
                    break;
                case 'delete': 
                    deleteEmail(args[0]);
                    break;
                case 'search':
                    searchEmails(args. join(' '));
                    break;
                case 'stats':
                    showStats();
                    break;
                case 'clear': 
                    emails = [];
                    saveEmails();
                    console.log('✅ All emails cleared');
                    break;
                case 'help': 
                    showHelp();
                    break;
                case 'exit':
                    console.log('👋 Shutting down...');
                    server.close();
                    process.exit(0);
                    break;
                default: 
                    if (cmd) console.log('Unknown command.  Type "help" for commands.');
            }
            prompt();
        });
    };
    prompt();
}

// ============ START SERVER ============
loadEmails();

server.listen(CONFIG.port, () => {
    console. log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║            📧  MTA MAIL SERVER v1.0                        ║
║                                                            ║
╠════════════════════════════════════════════════════════════╣
║  Status:       ✅ RUNNING                                  ║
║  Port:        ${CONFIG. port}                              ║
║  Hostname:    ${CONFIG.hostname}                           ║
║  Max Size:    ${CONFIG. maxMessageSize / (1024 * 1024)} MB ║
╠════════════════════════════════════════════════════════════╣
║  Type "help" for available commands                        ║
╚════════════════════════════════════════════════════════════╝
    `);
    startCLI();
});