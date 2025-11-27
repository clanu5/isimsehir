const { WOLF } = require('wolf.js');
const fs = require('fs');
const path = require('path');

// 🎯 YETKİLİ AYARLARI
const BOT_OWNER_ID = 72985614; // Botu gruba sokma yetkisine sahip kullanıcı ID'si

// ⚙️ OYUN AYARLARI
const BASE_QUESTION_COUNT = 3; // Başlangıç soru sayısı
const BASE_LETTER_COUNT = 3;   // Başlangıç harf sayısı

// Seviye Atlama Eşikleri (Index 0 = Level 1'i bitirmek için, yani Level 2'ye geçiş)
const LEVEL_THRESHOLDS = [0, 30, 80, 120, 200, 300, 450, 650]; 

let GAME_CATEGORIES_DATA = {};
const JSON_FILE_NAME = 'soru-cevap.json';
const LETTERS = "ABCDEFGHIJKLMNOPRSTUVYZ"; 

// Yetenek Detayları (Açıklama ve Tekrar Kullanılabilirlik)
const SKILL_DETAILS = {
    1: { name: "Ekstra Puan (+10)", cumulative: true, desc: "Bu turdaki tüm soruları doğru bilirsen, her seviye için +10 (toplamda +10*yetenek seviyesi) ekstra puan kazanırsın." },
    2: { name: "Puan Bonusu (+5%)", cumulative: true, desc: "Her turda mevcut puanına, her seviye için %5 (toplamda +%5*yetenek seviyesi) puan eklenir." },
    3: { name: "Soru Sayısı (+1)", cumulative: false, desc: "Oyunun soru sayısını kalıcı olarak 1 artırır (Mevcut: 3, 4, 5...)." },
    4: { name: "Harf Sayısı (+1)", cumulative: false, desc: "Seçilen harf sayısını kalıcı olarak 1 artırır (Mevcut: 3, 4, 5...)." },
    5: { name: "Çarpma Kuralı", cumulative: false, desc: "2 doğru cevap verildiğinde bile skor çarpımı temel soru sayısı ile (3) hesaplanır (Normalde doğru cevap sayısı ile çarpılır)." }
};

// QUESTION_MAP (Önceki hali)
const QUESTION_MAP = {
    "arabada_bulunan": "Arabada bulunan bir şey söyle",
    "banyoda_bulunan": "Banyoda bulunan bir şey söyle",
    "mutfakta_bulunan": "Mutfakta bulunan bir eşya söyle",
    "okulda_bulunan": "Okulda bulunan bir şey söyle",
    "markette_satilan": "Markette satılan bir ürün söyle",
    "bilgisayar_terimi": "Bilgisayar ile ilgili bir terim söyle",
    "telefon_aksesuari": "Telefonla ilgili bir aksesuar söyle",
    "dogada_bulunan": "Doğada bulunan bir şey söyle",
    "elektronik_esya": "Elektronik bir eşya söyle",
    "kirmizi_olabilen": "Kırmızı renkte olabilen bir şey söyle",
    "barinakta_bulunan": "Barınakta bulunan bir şey söyle",
    "cantada_tasinan": "Çantada taşınabilen bir eşya söyle",
    "spor_salonunda": "Spor salonunda bulunan bir şey söyle",
    "muzikle_ilgili": "Müzikle ilgili bir şey söyle",
    "denizde_bulunan": "Denizde bulunan bir şey söyle",
    "kahvaltida_yenilen": "Kahvaltıda yenilen bir şey söyle",
    "kista_kullanilan": "Kışın kullanılan bir şey söyle",
    "yaz_aktiviteleri": "Yazın yapılan bir aktivite söyle",
    "tarlada_yetisen": "Tarlada yetişebilen bir ürün söyle"
};

// JSON dosyasını okuma fonksiyonu
function loadGameData() {
    try {
        const filePath = path.join(__dirname, JSON_FILE_NAME);
        const fileContent = fs.readFileSync(filePath, 'utf8');
        const data = JSON.parse(fileContent);
        
        GAME_CATEGORIES_DATA = data;
        console.log(`✅ Oyun verileri başarıyla yüklendi: ${Object.keys(GAME_CATEGORIES_DATA).length} kategori.`);
    } catch (error) {
        console.error(`❌ HATA: '${JSON_FILE_NAME}' dosyası yüklenemedi veya formatı hatalı:`, error.message);
        GAME_CATEGORIES_DATA = {}; 
    }
}
loadGameData();
const CATEGORY_KEYS = Object.keys(GAME_CATEGORIES_DATA);

// BOT SINIFI BAŞLANGICI
class ClanUsBot {
    constructor() {
        this.client = new WOLF();
        this.activeGames = {}; 
        this.setupEvents();
    }
    
    // --- TEMEL WOLF İŞLEVLERİ ---

    setupEvents() {
        this.client.on('ready', async () => {
            console.log('✅ Bot başarıyla giriş yaptı!');
            console.log(`👤 Bot ID: ${this.client.currentSubscriber.id}`);
            console.log(`📛 Bot Adı: ${this.client.currentSubscriber.nickname}`);
            console.log('--- Mesajları Dinliyor ---');
        });

        this.client.on('connected', () => {
            console.log('🌐 Wolf sunucusuna bağlandı');
        });

        this.client.on('message', async (message) => {
            await this.handleMessage(message);
        });

        this.client.on('error', (error) => {
            console.error('❌ Bot hatası:', error);
        });
    }

    // --- YARDIMCI FONKSİYONLAR ---
    
    getRandomElements(arr, count) {
        const shuffled = arr.sort(() => 0.5 - Math.random());
        return shuffled.slice(0, count);
    }
    
    async getNickname(userId) {
        try {
            const user = await this.client.subscriber.getById(userId);
            return user.nickname || userId;
        } catch {
            return userId;
        }
    }

    // --- OYUN BAŞLATMA/TUR BAŞLATMA ---

    async startGame(groupId, message, starterNickname) {
        if (this.activeGames[groupId] && this.activeGames[groupId].isRunning) {
            return message.reply("UYARI: Zaten bir kategori yarışması devam ediyor!");
        }
        
        if (CATEGORY_KEYS.length < BASE_QUESTION_COUNT) {
            return message.reply(`HATA: Yeterli soru kategorisi bulunmuyor! Lütfen ${JSON_FILE_NAME} dosyasını kontrol edin.`);
        }

        // Yeni oyuncu durumu başlatma
        const playerState = {
            level: 1,
            totalScore: 0,
            skillCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, // Yetenek sayacı
            questionCount: BASE_QUESTION_COUNT,
            letterCount: BASE_LETTER_COUNT,
        };

        this.activeGames[groupId] = {
            isRunning: true,
            isSelectingSkill: false, // Yetenek seçim aşamasında mı?
            starterId: message.sourceSubscriberId,
            playerState: playerState,
            currentRound: 0,
            questions: [],
            randomLetters: [],
            playerAnswers: {}
        };
        
        await message.reply(`🎉 ${starterNickname} için **Seviye 1** oyun başlatıldı! Toplam Puan: **0**. İlk tur başlıyor...`);
        await this.startNewRound(groupId, message);
    }

    async startNewRound(groupId, message) {
        const game = this.activeGames[groupId];
        const { questionCount, letterCount, level } = game.playerState;

        if (CATEGORY_KEYS.length < questionCount) {
             // Oyun bitmeli mi, yoksa soru sayısını mı azaltmalı? Basitlik için şu an bitiriyoruz.
             return this.endGame(groupId, message, "HATA: Yeterli kategori kalmadı, oyun sonlandırıldı.");
        }
        
        game.currentRound += 1;
        game.playerAnswers = {}; // Yeni tur için cevapları sıfırla
        game.isSelectingSkill = false; // Tur başladığına göre yetenek seçimi bitti

        const randomCategoryKeys = this.getRandomElements(CATEGORY_KEYS, questionCount);
        const randomLetters = this.getRandomElements(LETTERS.split(''), letterCount);
        const selectedLettersText = randomLetters.join(', ');
        
        const questions = randomCategoryKeys.map((key, index) => ({
            id: index + 1, 
            categoryKey: key,
            questionText: QUESTION_MAP[key]
        }));
        
        game.questions = questions;
        game.randomLetters = randomLetters;
        
        const questionList = questions.map(q => `> !c${q.id} ${q.questionText}`).join('\n');
        
        // Tur Başlatma mesajı
        await message.reply(`--- TUR ${game.currentRound} BAŞLADI (Seviye ${level}) ---
Harfler (${letterCount} adet): **${selectedLettersText}**
Soru Sayısı: **${questionCount}**

Aşağıdaki ${questionCount} soruya cevap verin. Cevaplar **bu harflerden herhangi biriyle** başlamalıdır.

Sorular:
${questionList}

Cevaplamak için her soru için ayrı ayrı komut kullanın: !c1 [cevap], !c2 [cevap]...`);
    }

    // --- CEVAP İŞLEME ---

    async handleQuestionAnswer(message, nickname) {
        const groupId = message.targetGroupId;
        const userId = message.sourceSubscriberId;
        const game = this.activeGames[groupId];
        
        if (!game || !game.isRunning) {
            return message.reply(`UYARI: Şu anda aktif bir oyun yok. ${nickname}, !oyun başlat yazarak başlatabilirsin.`);
        }
        
        // Kontrol: Oyunu sadece başlatan oynayabilir.
        if (game.starterId !== userId) {
            const starterNickname = await this.getNickname(game.starterId);
            return message.reply(`UYARI: ${nickname}, bu oyunu sadece **${starterNickname}** oynayabilir.`);
        }

        if (game.isSelectingSkill) {
            return message.reply(`UYARI: Şu anda yetenek seçim aşamasındasın. Cevap komutları yerine **!skill 1** veya **!skill 2** yazmalısın.`);
        }
        
        const text = message.body.trim(); 
        const textLower = text.toLowerCase();
        const match = textLower.match(/^!c(\d+)\s+(.+)$/); 
        
        if (!match) {
            return; 
        }
        
        const questionNumber = parseInt(match[1]);
        const answerText = match[2].trim();
        
        // Soru numarasının mevcut soru sayısına uygunluğunu kontrol et
        if (questionNumber < 1 || questionNumber > game.playerState.questionCount) {
            return message.reply(`HATA: Geçersiz soru numarası. Sadece 1'den ${game.playerState.questionCount}'a kadar cevap verebilirsiniz.`);
        }
        
        // Harf Kontrolü
        const requiredLetters = game.randomLetters.map(l => l.toLowerCase());
        const startsWithCorrectLetter = requiredLetters.some(letter => 
            answerText.toLowerCase().startsWith(letter)
        );

        if (!startsWithCorrectLetter) {
            return message.reply(`HATA: Cevabın, belirlenen harflerden (**${requiredLetters.join(', ').toUpperCase()}**) biriyle başlamıyor!`);
        }
        
        // Cevabı kaydet
        if (!game.playerAnswers[userId]) {
            game.playerAnswers[userId] = {};
        }
        game.playerAnswers[userId][questionNumber] = answerText;
        
        const answeredCount = Object.keys(game.playerAnswers[userId]).length;
        
        if (answeredCount === game.playerState.questionCount) {
             await message.reply(`[OK] ${nickname}, tüm ${game.playerState.questionCount} soruya cevabın kaydedildi. Puanlama başlatılıyor...`);
             await this.endRound(groupId, message);
        } else {
             await message.reply(`[OK] ${nickname}, ${questionNumber}. soru cevabı kaydedildi. Kalan ${game.playerState.questionCount - answeredCount} soruya cevap ver.`);
        }
    }
    
    // --- TUR SONUÇLANDIRMA VE SEVİYE KONTROLÜ ---

    async endRound(groupId, message) {
        const game = this.activeGames[groupId];
        if (!game || !game.isRunning) return;
        
        const userId = game.starterId;
        const playerAnswers = game.playerAnswers[userId] || {};
        const playerState = game.playerState;
        const requiredLetters = game.randomLetters.map(l => l.toLowerCase());
        
        let roundScore = 0;
        let totalCharCount = 0;
        let validAnswerCount = 0;

        // 1. Puanlama Mantığı
        for (let i = 1; i <= game.questions.length; i++) {
            const answer = playerAnswers[i];
            const questionData = game.questions.find(q => q.id === i);
            
            if (!answer) continue;
            
            const normalizedAnswer = answer.toLowerCase();
            const categoryWords = GAME_CATEGORIES_DATA[questionData.categoryKey];
            
            const startsWithCorrectLetter = requiredLetters.some(letter => normalizedAnswer.startsWith(letter));
            
            let isValid = false;
            
            if (startsWithCorrectLetter) {
                if (categoryWords && categoryWords.includes(normalizedAnswer)) {
                    isValid = true;
                }
            }
            
            if (isValid) {
                const charCount = answer.replace(/\s/g, "").length; 
                totalCharCount += charCount;
                validAnswerCount++;
            }
        }
        
        // Skor Çarpımını Belirleme (Yetenek 5 kontrolü)
        let multiplier = validAnswerCount;
        if (playerState.skillCounts[5] > 0 && validAnswerCount === 2) {
            multiplier = BASE_QUESTION_COUNT; // Skor 3 ile çarpılır
        }
        
        // Temel puan hesaplama
        roundScore = totalCharCount * multiplier;

        // Yetenek 1: Ekstra Puan (Tüm sorular doğru ise)
        if (validAnswerCount === game.playerState.questionCount && playerState.skillCounts[1] > 0) {
            const bonus = playerState.skillCounts[1] * 10;
            roundScore += bonus;
        }

        // Yetenek 2: %5 Puan Bonusu
        if (playerState.skillCounts[2] > 0) {
            const percentageBonus = playerState.skillCounts[2] * 0.05;
            roundScore *= (1 + percentageBonus);
        }
        
        roundScore = Math.round(roundScore); // Yuvarlama

        // Toplam Skoru Güncelle
        playerState.totalScore += roundScore;

        const nextLevelScore = LEVEL_THRESHOLDS[playerState.level];
        const isLevelUp = playerState.totalScore >= nextLevelScore;
        const nickname = await this.getNickname(game.starterId);

        let roundMessage = `--- TUR ${game.currentRound} SONUÇLARI ---\n`;
        roundMessage += `${nickname}: **${roundScore} Puan** kazandı. (Toplam Puan: **${playerState.totalScore}**)\n`;
        roundMessage += `Doğru Cevap: ${validAnswerCount} / ${game.questions.length}\n`;

        if (isLevelUp) {
            playerState.level += 1;
            const newLevel = playerState.level;
            roundMessage += `\n🎉 **TEBRİKLER! ${newLevel}. SEVİYEYE GEÇTİN!** 🎉\n`;
            
            await message.reply(roundMessage);
            await this.sendSkillOptions(groupId, message, nickname);
        } else {
            const remaining = nextLevelScore - playerState.totalScore;
            roundMessage += `Bir sonraki seviyeye (${playerState.level + 1}) kalana: **${remaining} Puan**\n`;
            await message.reply(roundMessage);
            await this.startNewRound(groupId, message); // Yeni turu başlat
        }
    }

    // --- YETENEK SEÇİMİ ---

    async sendSkillOptions(groupId, message, nickname) {
        const game = this.activeGames[groupId];
        game.isSelectingSkill = true;

        const availableSkills = Object.keys(SKILL_DETAILS).map(Number);
        const playerSkills = game.playerState.skillCounts;
        
        let selectableSkills = availableSkills.filter(id => {
            // Sadece bir kez alınabilen yetenekler için kontrol
            if (!SKILL_DETAILS[id].cumulative && playerSkills[id] > 0) {
                return false;
            }
            return true;
        });

        // Seçilebilecek yetenek kalmadıysa (çok nadir)
        if (selectableSkills.length === 0) {
            selectableSkills = availableSkills;
        }

        const randomOptions = this.getRandomElements(selectableSkills, 2);
        game.skillOptions = randomOptions;

        let skillMessage = `--- YETENEK SEÇİMİ (Seviye ${game.playerState.level}) ---\n`;
        skillMessage += `${nickname}, aşağıdaki 2 yetenekten birini seçmelisin:\n\n`;

        randomOptions.forEach((id, index) => {
            const detail = SKILL_DETAILS[id];
            const currentLevel = playerSkills[id];
            const cumulativeText = detail.cumulative ? `(Mevcut Seviye: ${currentLevel + 1})` : `(Tek Seferlik)`;

            skillMessage += `**!skill ${index + 1}** seçeneği:\n`;
            skillMessage += `   ${detail.name} ${cumulativeText}\n`;
            skillMessage += `   Açıklama: ${detail.desc}\n\n`;
        });
        
        await message.reply(skillMessage);
    }
    
    async handleSkillSelection(message, nickname) {
        const groupId = message.targetGroupId;
        const userId = message.sourceSubscriberId;
        const game = this.activeGames[groupId];
        
        if (!game || game.starterId !== userId || !game.isSelectingSkill) {
            return;
        }

        const text = message.body.toLowerCase().trim();
        const match = text.match(/^!skill\s+([12])$/);
        
        if (!match) {
            return message.reply("HATA: Lütfen **!skill 1** veya **!skill 2** yazarak bir yetenek seçin.");
        }

        const selectedIndex = parseInt(match[1]) - 1;
        const skillId = game.skillOptions[selectedIndex];
        const skillName = SKILL_DETAILS[skillId].name;
        const playerState = game.playerState;

        // Yeteneği uygula
        playerState.skillCounts[skillId] = (playerState.skillCounts[skillId] || 0) + 1;

        if (skillId === 3) { // Soru Sayısı (+1)
            playerState.questionCount += 1;
        } else if (skillId === 4) { // Harf Sayısı (+1)
            playerState.letterCount += 1;
        }

        game.isSelectingSkill = false;
        
        await message.reply(`✅ ${nickname}, **${skillName}** yeteneğini seçtin! Oyun devam ediyor.`);
        
        // Yeni turu başlat
        await this.startNewRound(groupId, message);
    }


    // --- OYUNU TAMAMEN BİTİRME ---

    async endGame(groupId, message, reason = null) {
        const game = this.activeGames[groupId];
        if (!game) {
             if (message) return message.reply("UYARI: Bitirilebilecek bir oyun yok.");
             return;
        }

        const nickname = await this.getNickname(game.starterId);
        
        let finalMessage = `--- OYUN SONLANDIRILDI ---\n`;
        if (reason) {
            finalMessage += `Neden: ${reason}\n`;
        }
        
        finalMessage += `Oyuncu: **${nickname}**\n`;
        finalMessage += `Ulaşılan Seviye: **${game.playerState.level}**\n`;
        finalMessage += `Toplam Puan: **${game.playerState.totalScore}**\n`;
        finalMessage += `Toplam Tur: **${game.currentRound}**\n`;

        finalMessage += `\n--- KAZANILAN YETENEKLER --UN\n`;
        Object.keys(game.playerState.skillCounts).forEach(id => {
            const count = game.playerState.skillCounts[id];
            if (count > 0) {
                 finalMessage += `* ${SKILL_DETAILS[id].name} (Seviye ${count})\n`;
            }
        });
        
        delete this.activeGames[groupId];
        
        if (message) {
            await message.reply(finalMessage);
        } else {
            await this.client.messaging.sendGroupMessage(groupId, finalMessage);
        }
    }
    
    // --- MESAJ İŞLEYİCİ ---

    async handleMessage(message) {
        try {
            if (message.isFromClient) return;
            
            if (!message.body || typeof message.body !== 'string' || message.body.length === 0) {
                return; 
            }
            const user = message.sourceUser;
            const nickname = user ? user.nickname : message.sourceSubscriberId;
            const text = message.body.toLowerCase().trim();
            const groupId = message.targetGroupId;
            const userId = message.sourceSubscriberId; // Kullanıcı ID'si
            
            // YENİ: YETKİLİ KOMUT - Bota gruba girme emri
            const botGMatch = text.match(/^!bot\s+g\s+(\d+)$/);

            if (botGMatch && userId === BOT_OWNER_ID) {
                const targetGroupId = parseInt(botGMatch[1]);
                
                try {
                    await this.client.group.join(targetGroupId);
                    await message.reply(`✅ Bot, **${targetGroupId}** ID'li gruba başarıyla katıldı!`);
                } catch (error) {
                    console.error(`❌ Gruba katılma hatası (${targetGroupId}):`, error);
                    // Hata mesajını daha anlaşılır hale getirme
                    let errorMessage = error.message.includes('NOT_FOUND') ? "Böyle bir grup bulunamadı veya katılım mümkün değil." : error.message;
                    await message.reply(`❌ HATA: ${targetGroupId} ID'li gruba katılamadı. Sebep: ${errorMessage}`);
                }
                return; // Yetkili komutu işlendi, devam etme
            }

            if (message.isGroup) {
                switch (text) {
                    case '!test':
                        const game = this.activeGames[groupId];
                        const gameStatus = game && game.isRunning 
                            ? `Bot aktif. Aktif oyun var. (Seviye ${game.playerState.level}, Toplam Puan: ${game.playerState.totalScore})` 
                            : 'Bot aktif. Aktif oyun yok.';
                            
                        await message.reply(`${nickname}, ${gameStatus}`);
                        break;
                        
                    case '!oyun başlat':
                        await this.startGame(groupId, message, nickname);
                        break;
                        
                    case '!bitir':
                        await this.endGame(groupId, message, "Oyuncu isteğiyle sonlandırıldı.");
                        break;
                }
                
                // Yetenek seçim komutlarını kontrol et
                if (text.startsWith('!skill ')) {
                    await this.handleSkillSelection(message, nickname);
                }
            
                // Cevap komutlarını kontrol et
                if (text.match(/^!c\d+\s+/)) {
                    await this.handleQuestionAnswer(message, nickname);
                }
            }

        } catch (error) {
            console.error('Mesaj işleme hatası:', error);
        }
    }

    async startBot() {
        try {
            console.log('🔑 Giriş yapılıyor...');
            const EMAIL = 'clanus600@gmail.com'; 
            const PASSWORD = 'yasuo123';
            
            await this.client.login(EMAIL, PASSWORD);
        } catch (error) {
            console.error('❌ Giriş hatası:', error.message);
            setTimeout(() => this.startBot(), 10000);
        }
    }
}

// Botu başlatma kısmı
async function main() {
    console.log('=================================');
    console.log('🤖 ClanUs Yeni Mekanik Oyun Botu');
    console.log('⏰ ' + new Date().toLocaleString());
    console.log('=================================');
    const bot = new ClanUsBot();
    await bot.startBot();
}

// Hata yakalama ve başlatma
process.on('unhandledRejection', (error) => { console.error('❌ İşlenmeyen hata:', error); });
process.on('uncaughtException', (error) => { console.error('❌ Yakalanmayan hata:', error); });
process.on('SIGINT', () => { console.log('\n🛑 Bot kapatılıyor...'); process.exit(0); });
main().catch(error => { console.error('❌ Bot başlatma hatası:', error); });