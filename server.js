const express = require('express');
const cors = require('cors');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());

// Inicialização do cliente WhatsApp
const client = new Client({
    authStrategy: new LocalAuth()
});

let isClientReady = false;

// Eventos do cliente WhatsApp
client.on('qr', (qr) => {
    console.log('QR Code recebido, escaneie com o WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log('Cliente WhatsApp está pronto!');
    isClientReady = true;
});

client.on('authenticated', () => {
    console.log('WhatsApp autenticado com sucesso!');
});

client.on('auth_failure', (msg) => {
    console.error('Falha na autenticação:', msg);
});

client.on('disconnected', (reason) => {
    console.log('Cliente WhatsApp desconectado:', reason);
    isClientReady = false;
});

// Inicializar cliente
client.initialize();

// Função para formatar número de telefone
function formatPhoneNumber(phoneNumber) {
    // Remove todos os caracteres não numéricos
    let cleaned = phoneNumber.replace(/\D/g, '');

    // Se começar com 0, remove o 0
    if (cleaned.startsWith('0')) {
        cleaned = cleaned.substring(1);
    }

    // Se não começar com código do país, adiciona 55 (Brasil)
    if (!cleaned.startsWith('55')) {
        cleaned = '55' + cleaned;
    }

    return cleaned + '@c.us';
}

// Rota de status
app.get('/status', (req, res) => {
    res.json({
        status: isClientReady ? 'connected' : 'disconnected',
        message: isClientReady ? 'WhatsApp client is ready' : 'WhatsApp client is not ready'
    });
});

// Rota principal para envio de mensagens
app.post('/send-message', async (req, res) => {
    try {
        const { phoneNumber, message } = req.body;

        // Validações
        if (!phoneNumber || !message) {
            return res.status(400).json({
                success: false,
                error: 'phoneNumber e message são obrigatórios'
            });
        }

        if (!isClientReady) {
            return res.status(503).json({
                success: false,
                error: 'Cliente WhatsApp não está conectado'
            });
        }

        // Formatar número de telefone
        const formattedNumber = formatPhoneNumber(phoneNumber);

        // Verificar se o número existe no WhatsApp
        const isRegistered = await client.isRegisteredUser(formattedNumber);
        if (!isRegistered) {
            return res.status(400).json({
                success: false,
                error: 'Número não está registrado no WhatsApp'
            });
        }

        // Enviar mensagem
        const sentMessage = await client.sendMessage(formattedNumber, message);

        res.json({
            success: true,
            messageId: sentMessage.id.id,
            timestamp: sentMessage.timestamp,
            to: phoneNumber,
            message: message
        });

    } catch (error) {
        console.error('Erro ao enviar mensagem:', error);
        res.status(500).json({
            success: false,
            error: 'Erro interno do servidor',
            details: error.message
        });
    }
});

// Rota para envio de mensagens em lote
app.post('/send-bulk-messages', async (req, res) => {
    try {
        const { messages } = req.body;

        if (!Array.isArray(messages) || messages.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'messages deve ser um array não vazio'
            });
        }

        if (!isClientReady) {
            return res.status(503).json({
                success: false,
                error: 'Cliente WhatsApp não está conectado'
            });
        }

        const results = [];

        for (const msg of messages) {
            try {
                const { phoneNumber, message } = msg;

                if (!phoneNumber || !message) {
                    results.push({
                        phoneNumber: phoneNumber || 'N/A',
                        success: false,
                        error: 'phoneNumber e message são obrigatórios'
                    });
                    continue;
                }

                const formattedNumber = formatPhoneNumber(phoneNumber);
                const isRegistered = await client.isRegisteredUser(formattedNumber);

                if (!isRegistered) {
                    results.push({
                        phoneNumber,
                        success: false,
                        error: 'Número não está registrado no WhatsApp'
                    });
                    continue;
                }

                const sentMessage = await client.sendMessage(formattedNumber, message);

                results.push({
                    phoneNumber,
                    success: true,
                    messageId: sentMessage.id.id,
                    timestamp: sentMessage.timestamp
                });

                // Pequeno delay para evitar spam
                await new Promise(resolve => setTimeout(resolve, 1000));

            } catch (error) {
                results.push({
                    phoneNumber: msg.phoneNumber || 'N/A',
                    success: false,
                    error: error.message
                });
            }
        }

        res.json({
            success: true,
            results: results,
            summary: {
                total: messages.length,
                successful: results.filter(r => r.success).length,
                failed: results.filter(r => !r.success).length
            }
        });

    } catch (error) {
        console.error('Erro ao enviar mensagens em lote:', error);
        res.status(500).json({
            success: false,
            error: 'Erro interno do servidor',
            details: error.message
        });
    }
});

// Middleware de tratamento de erros
app.use((error, req, res, next) => {
    console.error('Erro não tratado:', error);
    res.status(500).json({
        success: false,
        error: 'Erro interno do servidor'
    });
});

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
    console.log(`Status: http://localhost:${PORT}/status`);
    console.log(`Enviar mensagem: POST http://localhost:${PORT}/send-message`);
});

// Tratamento de encerramento gracioso
process.on('SIGINT', async () => {
    console.log('Encerrando servidor...');
    if (isClientReady) {
        await client.destroy();
    }
    process.exit(0);
});