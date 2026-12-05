import fs from 'node:fs';

const BATCH_1 = [
  // ==================== SOUTH ASIA (16) ====================
  {
    id: 'hindustani',
    name: 'Hindustani Peoples',
    nativeName: 'हिन्दुस्तानी · ہندوستانی',
    romanized: 'Hindustani',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Indo-Aryan)',
    primaryLanguageCodes: ['hi', 'ur'],
    color: '#e07a38',
    image: 'ethno_hindustani_1796459736632.jpg',
    imageCaption: 'Sandstone riverfront architecture and handwoven silk textiles along the Ganges plain in Varanasi, heartland of the Hindi–Urdu cultural belt.',
    populationEstimate: '~650–700 million',
    homeland: 'Indo-Gangetic Plain (Northern & Central India, Pakistan)',
    writingTradition: 'Devanagari and Perso-Arabic (Nastaliq) scripts',
    overview: 'The Hindustani cultural continuum encompasses the interconnected Hindi- and Urdu-speaking peoples of the Indo-Gangetic Plain and central northern India—including speakers of Bhojpuri, Awadhi, Magahi, Braj, Rajasthani, Chhattisgarhi, Maithili, and Haryanvi. Bound by shared classical music, culinary idioms, and epic literary traditions, this belt forms the demographic heartland of South Asia.',
    originsAndHistory: 'Descended from Indo-Aryan linguistic communities that blended with earlier Harappan and Gangetic societies during the first millennium BCE, the region fostered the Maurya and Gupta empires, classical Sanskrit and Prakrit scholarship, and later the Indo-Persian court culture of the Delhi Sultanate and Mughal Empire, which crystallized modern Hindustani.',
    geographyAndSubregions: 'Stretches from the Thar Desert of Rajasthan across Uttar Pradesh, Bihar, Madhya Pradesh, Haryana, Himachal Pradesh, Uttarakhand, and Chhattisgarh, as well as the Muhajir and Urdu-speaking urban centers of Pakistan and historic diaspora communities in Fiji, Mauritius, Trinidad, and Suriname.',
    culturalHeritage: [
      { title: 'Hindustani Classical Music', category: 'Music', detail: 'Improvisational raga and tala traditions spanning dhrupad, khayal, sitar, sarod, and tabla.' },
      { title: 'Bhakti & Sufi Literary Canon', category: 'Literature', detail: 'Devotional poetry of Kabir, Tulsidas, Mirabai, Amir Khusrau, and Mirza Ghalib bridging Hindu and Islamic idioms.' },
      { title: 'Textile & Craft Guilds', category: 'Material Culture', detail: 'Banarasi silk brocade, Lucknow chikankari embroidery, and Rajasthani block-printed cottons.' }
    ],
    relatedPeoples: ['punjabis', 'bengalis', 'marathi', 'gujarati', 'sindhi', 'nepali'],
    references: [
      'Masica, C. P. (1991). The Indo-Aryan Languages. Cambridge University Press.',
      'Orsini, F. (2002). The Hindi Public Sphere 1920–1940. Oxford University Press.'
    ],
    match: {
      patterns: [
        '\\bhindi\\b',
        '\\burdu\\b',
        '\\bhindustani\\b',
        '\\bbhojpuri\\b',
        '\\bawadhi\\b',
        '\\bmagahi\\b',
        '\\bmaithili\\b',
        '\\bchhattisgarhi\\b',
        '\\brajasthani\\b',
        '\\bmarwari\\b',
        '\\bmewari\\b',
        '\\bbundeli\\b',
        '\\bbagheli\\b',
        '\\bharyanvi\\b',
        '\\bbraj\\b',
        '\\bgarhwali\\b',
        '\\bkumaoni\\b',
        '\\bgujjar\\b',
        '\\bmuhajir\\b',
        '\\bdhondhari\\b',
        '\\bmalvi\\b',
        '\\bnimadi\\b'
      ],
      excludePatterns: ['\\bfiji\\s*indian\\b']
    }
  },
  {
    id: 'telugu',
    name: 'Telugu',
    nativeName: 'తెలుగువారు',
    romanized: 'Teluguvāru',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Dravidian (South-Central)',
    primaryLanguageCodes: ['te'],
    color: '#d4943a',
    image: '',
    imageCaption: '',
    populationEstimate: '~95–120 million',
    homeland: 'Andhra Pradesh and Telangana (Eastern Deccan, India)',
    writingTradition: 'Telugu script (rounded Brahmic abugida)',
    overview: 'The Telugu people are the largest Dravidian ethnolinguistic group in India, anchored in the fertile deltas of the Krishna and Godavari rivers and the Deccan plateau of Telangana and Rayalaseema.',
    originsAndHistory: 'Historical dynasties including the Satavahanas, Eastern Chalukyas, Kakatiyas, and the Vijayanagara Empire shaped Telugu statecraft, temple architecture, and courtly literature from the first millennium CE onward.',
    geographyAndSubregions: 'Concentrated across Andhra Pradesh and Telangana with substantial communities in neighboring Tamil Nadu, Karnataka, Odisha, and a global technology and academic diaspora.',
    culturalHeritage: [
      { title: 'Kuchipudi Classical Dance', category: 'Performing Arts', detail: 'Dance-drama tradition originating in the village of Kuchipudi combining rhythmic footwork with expressive storytelling.' },
      { title: 'Carnatic Music Heritage', category: 'Music', detail: 'Telugu serves as the foremost lyrical language of Carnatic music through composers such as Tyagaraja and Annamacharya.' },
      { title: 'Kalamkari & Pochampally Ikat', category: 'Textiles', detail: 'Hand-painted mordant-dyed cotton narratives and geometric silk ikat weaving.' }
    ],
    relatedPeoples: ['tamils', 'kannadiga', 'malayali', 'marathi', 'odia'],
    references: [
      'Krishnamurti, B. (2003). The Dravidian Languages. Cambridge University Press.',
      'Talbot, C. (2001). Precolonial India in Practice: Society, Region, and Identity in Medieval Andhra. Oxford University Press.'
    ],
    match: {
      patterns: ['\\btelugu\\b', '\\bandhra\\b']
    }
  },
  {
    id: 'marathi',
    name: 'Marathi',
    nativeName: 'मराठी माणसे',
    romanized: 'Marāṭhī',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Southern Indo-Aryan)',
    primaryLanguageCodes: ['mr'],
    color: '#d96b38',
    image: '',
    imageCaption: '',
    populationEstimate: '~95–105 million',
    homeland: 'Maharashtra and Konkan Coast (Western India)',
    writingTradition: 'Devanagari (historically Modi script)',
    overview: 'The Marathi people inhabit the western Deccan plateau and Konkan coast of India, distinguished by a robust maritime, agrarian, and martial heritage alongside a deep literary and theatrical tradition.',
    originsAndHistory: 'Evolving from Maharashtri Prakrit, Marathi political identity rose to pan-Indian prominence in the 17th and 18th centuries under Chhatrapati Shivaji Maharaj and the Maratha Confederacy, which controlled much of the subcontinent.',
    geographyAndSubregions: 'Centered in Maharashtra—spanning Konkan, Desh (Western Maharashtra), Marathwada, and Vidarbha—with historic communities in Goa, northern Karnataka, Madhya Pradesh, and Gujarat.',
    culturalHeritage: [
      { title: 'Varkari Bhakti Tradition', category: 'Literature', detail: 'Pilgrimage and abhang devotional poetry of Dnyaneshwar, Tukaram, and Namdev centered on Pandharpur.' },
      { title: 'Lavani & Marathi Theatre', category: 'Performing Arts', detail: 'Rhythmic folk performance paired with one of South Asia’s most vibrant modern literary stage traditions.' },
      { title: 'Paithani Silk & Hill Forts', category: 'Architecture & Craft', detail: 'Tapestry-woven gold-bordered sarees and Sahyadri mountain fortresses.' }
    ],
    relatedPeoples: ['gujarati', 'hindustani', 'kannadiga', 'telugu'],
    references: [
      'Gordon, S. (1993). The Marathas 1600–1818. Cambridge University Press.',
      'Deshpande, P. (2007). Creative Pasts: Historical Memory and Identity in Western India. Columbia University Press.'
    ],
    match: {
      patterns: ['\\bmarathi\\b', '\\bkonkani\\b', '\\bmaratha\\b']
    }
  },
  {
    id: 'gujarati',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    romanized: 'Gujarātī',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Western Indo-Aryan)',
    primaryLanguageCodes: ['gu'],
    color: '#c9883a',
    image: '',
    imageCaption: '',
    populationEstimate: '~60–65 million',
    homeland: 'Gujarat (Western India)',
    writingTradition: 'Gujarati script (Brahmic abugida without top bar)',
    overview: 'The Gujarati people are a coastal and mercantile western Indian people whose long maritime engagement across the Arabian Sea linked India to East Africa, Arabia, and Southeast Asia for millennia.',
    originsAndHistory: 'Rooted in ancient Indus Valley port civilizations such as Lothal and later the Solanki and Gujarat Sultanate polities, Gujarati commercial guilds shaped Indian Ocean trade networks and played a central role in India’s 20th-century independence movement.',
    geographyAndSubregions: 'Spans mainland Gujarat, the Saurashtra (Kathiawar) peninsula, and Kutch, alongside large historic diasporas in East Africa, the United Kingdom, and North America.',
    culturalHeritage: [
      { title: 'Garba & Dandiya Raas', category: 'Performing Arts', detail: 'Circular community dances performed during Navratri celebrating rhythmic devotion and harvest.' },
      { title: 'Stepwells & Carved Timber', category: 'Architecture', detail: 'Intricately sculpted subterranean vav stepwells such as Rani ki Vav and historic wooden pol townhouses.' },
      { title: 'Patola Double Ikat & Bandhani', category: 'Textiles', detail: 'Precision silk weaving of Patan and vibrant tie-resist textiles of Kutch and Jamnagar.' }
    ],
    relatedPeoples: ['marathi', 'sindhi', 'hindustani', 'punjabis'],
    references: [
      'Sheikh, S. (2010). Forging a Region: Sultans, Traders, and Pilgrims in Gujarat, 1200–1500. Oxford University Press.'
    ],
    match: {
      patterns: ['\\bgujarati\\b', '\\bkachchi\\b', '\\bkutchi\\b', '\\bsaurashtri\\b']
    }
  },
  {
    id: 'malayali',
    name: 'Malayali',
    nativeName: 'മലയാളി',
    romanized: 'Malayāḷi',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Dravidian (Southern)',
    primaryLanguageCodes: ['ml'],
    color: '#3f9c6e',
    image: '',
    imageCaption: '',
    populationEstimate: '~40–58 million',
    homeland: 'Kerala and Lakshadweep (Malabar Coast, India)',
    writingTradition: 'Malayalam script (Grantha-derived Brahmic script)',
    overview: 'The Malayali people inhabit the lush Malabar Coast of southwestern India, renowned for centuries-old Indian Ocean spice trade connections, religious pluralism, high literacy, and distinctive performing arts.',
    originsAndHistory: 'Emerging from the ancient Chera kingdom of Sangam-era South India, Malayalam diverged from Middle Tamil between the 9th and 13th centuries while Malabar ports welcomed Arab, Jewish, Chinese, and Syrian Christian merchants.',
    geographyAndSubregions: 'Concentrated in Kerala and the Lakshadweep archipelago—encompassing Malabar, Cochin, and Travancore—plus a major modern diaspora across the Persian Gulf and worldwide.',
    culturalHeritage: [
      { title: 'Kathakali & Mohiniyattam', category: 'Performing Arts', detail: 'Elaborate classical dance-drama with vivid natural pigments, mudras, and percussive chenda accompaniment.' },
      { title: 'Backwater Boat Races & Onam', category: 'Festivals', detail: 'Harvest celebrations featuring grand sadya vegetarian banquets and chundan vallam snake-boat races.' },
      { title: 'Nalukettu Timber Architecture', category: 'Architecture', detail: 'Sloping-roof courtyard residences engineered for monsoon ventilation and shade.' }
    ],
    relatedPeoples: ['tamils', 'kannadiga', 'telugu'],
    references: [
      'Menon, A. S. (2007). A Survey of Kerala History. DC Books.'
    ],
    match: {
      patterns: ['\\bmalayali\\b', '\\bmalayalam\\b', '\\bmappila\\b']
    }
  },
  {
    id: 'kannadiga',
    name: 'Kannadiga',
    nativeName: 'ಕನ್ನಡಿಗರು',
    romanized: 'Kannaḍigaru',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Dravidian (Southern)',
    primaryLanguageCodes: ['kn'],
    color: '#c76d44',
    image: '',
    imageCaption: '',
    populationEstimate: '~45–50 million',
    homeland: 'Karnataka (Southwestern Deccan, India)',
    writingTradition: 'Kannada script',
    overview: 'The Kannadiga people are a Dravidian people of southwestern India whose literary, architectural, and musical legacy spans over 1,500 years across the Western Ghats and Deccan plateau.',
    originsAndHistory: 'Great regional empires—including the Kadambas, Badami Chalukyas, Rashtrakutas, Hoysalas, Vijayanagara, and the Kingdom of Mysore—sponsored monumental stone temples and a classical literary corpus stretching back to the 9th-century Kavirajamarga.',
    geographyAndSubregions: 'Spans Old Mysore, Coastal Karavali, Malnad highlands, and North Karnataka, with Bengaluru serving as a major global science and engineering hub.',
    culturalHeritage: [
      { title: 'Yakshagana Folk Theatre', category: 'Performing Arts', detail: 'All-night coastal dance-drama combining soaring headdresses, improvised dialogue, and maddale drumming.' },
      { title: 'Hoysala & Chalukya Temple Carving', category: 'Architecture', detail: 'Star-shaped soapstone temples at Belur, Halebidu, and Pattadakal famed for filigree sculpture.' },
      { title: 'Vachana & Dasa Sahitya', category: 'Literature', detail: 'Egalitarian Kannada verse by Basavanna, Akka Mahadevi, and Purandara Dasa, founder of Carnatic pedagogy.' }
    ],
    relatedPeoples: ['tamils', 'telugu', 'malayali', 'marathi'],
    references: [
      'Kamath, S. U. (2001). A Concise History of Karnataka. Jupiter Books.'
    ],
    match: {
      patterns: ['\\bkannadiga\\b', '\\bkannada\\b', '\\btulu\\b', '\\bkodava\\b']
    }
  },
  {
    id: 'odia',
    name: 'Odia',
    nativeName: 'ଓଡ଼ିଆ',
    romanized: 'Oḍiā',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Eastern Indo-Aryan)',
    primaryLanguageCodes: ['or'],
    color: '#d47c4a',
    image: '',
    imageCaption: '',
    populationEstimate: '~38–42 million',
    homeland: 'Odisha (Eastern Coastal India)',
    writingTradition: 'Odia script (curvilinear palm-leaf Brahmic script)',
    overview: 'The Odia people inhabit the eastern seaboard and forested plateau of Odisha along the Bay of Bengal, inheriting the maritime and artistic legacy of ancient Kalinga.',
    originsAndHistory: 'Known in antiquity as Kalinga—whose resistance to Emperor Ashoka in 261 BCE famously catalyzed his embrace of Buddhism—the region flourished under the Eastern Ganga and Gajapati dynasties, erecting Konark and Puri.',
    geographyAndSubregions: 'Concentrated in the Mahanadi delta and coastal plains of Odisha alongside western Sambalpuri highlands and neighboring districts of West Bengal, Jharkhand, and Andhra Pradesh.',
    culturalHeritage: [
      { title: 'Odissi Classical Dance', category: 'Performing Arts', detail: 'Fluid sculptural classical dance modeled on temple reliefs with distinctive tribhanga postures.' },
      { title: 'Pattachitra & Palm-Leaf Painting', category: 'Visual Arts', detail: 'Fine mineral-pigment cloth scrolls and etched talapatra manuscripts.' },
      { title: 'Kalinga Temple Architecture', category: 'Architecture', detail: 'Soaring rekha-deula sandstone spires exemplified by Konark Sun Temple and Jagannath Temple in Puri.' }
    ],
    relatedPeoples: ['bengalis', 'telugu', 'hindustani', 'santal'],
    references: [
      'Kulke, H., & Rothermund, D. (2016). A History of India. Routledge.'
    ],
    match: {
      patterns: ['\\bodia\\b', '\\boriya\\b', '\\bsambalpuri\\b']
    }
  },
  {
    id: 'sindhi',
    name: 'Sindhi',
    nativeName: 'سنڌي · सिन्धी',
    romanized: 'Sindhī',
    direction: 'rtl',
    region: 'South Asia',
    languageFamily: 'Indo-European (Northwestern Indo-Aryan)',
    primaryLanguageCodes: ['sd'],
    color: '#c46a52',
    image: '',
    imageCaption: '',
    populationEstimate: '~40–45 million',
    homeland: 'Sindh (Lower Indus Valley, Pakistan) and Indian diaspora',
    writingTradition: 'Perso-Arabic Sindhi script and Devanagari',
    overview: 'The Sindhi people are the historic inhabitants of the lower Indus River valley—home to Mohenjo-daro—known for Sufi poetic syncretism, ajrak block-printing, and maritime commerce.',
    originsAndHistory: 'Situated at the gateway between South Asia and the Iranian plateau, Sindh witnessed Indus Valley urbanism, early Islamic arrival in 711 CE, and the flourishing Soomra, Samma, and Kalhora cultural eras; following the 1947 Partition, Hindu Sindhis formed vibrant commercial communities across India and abroad.',
    geographyAndSubregions: 'Centered across Sindh province in southern Pakistan (Hyderabad, Sukkur, Larkana, Karachi, Thar) with diaspora communities across Gujarat, Maharashtra, Rajasthan, and global trade hubs.',
    culturalHeritage: [
      { title: 'Shah Jo Risalo & Sufi Music', category: 'Literature & Music', detail: 'Mystical poetry of Shah Abdul Latif Bhittai sung with the five-stringed danburo lute.' },
      { title: 'Ajrak Indigo Block-Printing', category: 'Textiles', detail: 'Multi-stage crimson and indigo geometric cotton shawls rooted in ancient Indus dyeing traditions.' },
      { title: 'Ralli Patchwork Quilts', category: 'Craft', detail: 'Hand-stitched geometric quilts crafted by women across Sindh and Thar.' }
    ],
    relatedPeoples: ['punjabis', 'gujarati', 'baloch', 'hindustani'],
    references: [
      'Ansari, S. (1992). Sufi Saints and State Power: The Pirs of Sind, 1843–1947. Cambridge University Press.'
    ],
    match: {
      patterns: ['\\bsindhi\\b', '\\blasi\\b', '\\bthari\\b']
    }
  },
  {
    id: 'assamese',
    name: 'Assamese',
    nativeName: 'অসমীয়া',
    romanized: 'Oxomiya',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Eastern Indo-Aryan)',
    primaryLanguageCodes: ['as'],
    color: '#529c78',
    image: '',
    imageCaption: '',
    populationEstimate: '~16–20 million',
    homeland: 'Brahmaputra Valley (Assam, Northeast India)',
    writingTradition: 'Assamese-Bengali script',
    overview: 'The Assamese people inhabit the fertile Brahmaputra River valley of northeastern India, representing a cultural synthesis of Indo-Aryan, Tibeto-Burman, Tai-Ahom, and Austroasiatic traditions.',
    originsAndHistory: 'Shaped by ancient Kamarupa and six centuries of the Tai-Ahom kingdom (1228–1826), Assamese identity was unified through the neo-Vaishnavite Ekasarana cultural renaissance led by polymath Srimanta Sankardev.',
    geographyAndSubregions: 'Centered in Upper and Lower Assam along the Brahmaputra basin, bordering the Himalayan foothills, Bhutan, and Myanmar.',
    culturalHeritage: [
      { title: 'Bihu Festivals & Dance', category: 'Festivals', detail: 'Seasonal agrarian celebrations marked by dhol drumming, pepa buffalo-horn flutes, and joyful community dance.' },
      { title: 'Muga Golden Silk', category: 'Textiles', detail: 'Naturally shimmering golden silk woven exclusively in Assam into mekhela sador garments.' },
      { title: 'Sattriya Dance & Bhaona', category: 'Performing Arts', detail: 'Monastic classical dance-theatre preserved in river-island satras such as Majuli.' }
    ],
    relatedPeoples: ['bengalis', 'odia', 'bamar', 'thai'],
    references: [
      'Baruah, S. (1999). India Against Itself: Assam and the Politics of Nationality. University of Pennsylvania Press.'
    ],
    match: {
      patterns: ['\\bassamese\\b', '\\bahom\\b', '\\bbishnupriya\\b']
    }
  },
  {
    id: 'sinhalese',
    name: 'Sinhalese',
    nativeName: 'සිංහල',
    romanized: 'Siṁhala',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Insular Indo-Aryan)',
    primaryLanguageCodes: ['si'],
    color: '#c98a3e',
    image: '',
    imageCaption: '',
    populationEstimate: '~17–18 million',
    homeland: 'Sri Lanka',
    writingTradition: 'Sinhala script (rounded Brahmic abugida)',
    overview: 'The Sinhalese are the majority ethnolinguistic group of Sri Lanka, preserving an island Indo-Aryan language and one of the world’s longest continuous Theravada Buddhist civilizations.',
    originsAndHistory: 'Ancient hydraulic kingdoms centered at Anuradhapura and Polonnaruwa engineered vast irrigation reservoirs (wewas) and monumental stupas from the 3rd century BCE onward, later continuing through the highland Kingdom of Kandy.',
    geographyAndSubregions: 'Inhabit the southern, western, central highland, and north-central plains of Sri Lanka, sharing the island with Sri Lankan Tamils, Moors, and Indigenous Vedda communities.',
    culturalHeritage: [
      { title: 'Kandyan Dance & Esala Perahera', category: 'Performing Arts', detail: 'Acrobatic ceremonial drumming and masked dance processions of the central highlands.' },
      { title: 'Ancient Hydraulic Engineering', category: 'Architecture', detail: 'Interconnected monsoon tanks, sluice gates, and rock-cut citadels such as Sigiriya.' },
      { title: 'Pali & Sinhala Chronicles', category: 'Literature', detail: 'Continuous historical annals including the Mahavamsa and classical sandesha poetry.' }
    ],
    relatedPeoples: ['tamils', 'malayali', 'bengalis', 'bamar'],
    references: [
      'De Silva, K. M. (2005). A History of Sri Lanka. Penguin Books.'
    ],
    match: {
      patterns: ['\\bsinhalese\\b', '\\bsinhala\\b']
    }
  },
  {
    id: 'nepali',
    name: 'Nepali & Pahari Peoples',
    nativeName: 'नेपाली',
    romanized: 'Nepālī',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Northern Indo-Aryan / Pahari)',
    primaryLanguageCodes: ['ne'],
    color: '#b8544b',
    image: '',
    imageCaption: '',
    populationEstimate: '~25–30 million',
    homeland: 'Central Himalayas (Nepal, Sikkim, Darjeeling, Southern Bhutan)',
    writingTradition: 'Devanagari script',
    overview: 'The Nepali-speaking peoples of the central Himalayas unite Khas-Pahari Indo-Aryan communities with closely intertwined Himalayan mountain cultures across terraced valleys from western Nepal to Darjeeling and Sikkim.',
    originsAndHistory: 'Originating from the medieval Khasa Malla kingdom of western Nepal, Nepali spread eastward with the 18th-century unification of Nepal by the Gorkha dynasty, becoming a shared lingua franca alongside Newar, Magar, Gurung, Tamang, Rai, and Limbu traditions.',
    geographyAndSubregions: 'Spans the middle hills and Terai plains of Nepal, plus Indian Himalayan regions of Sikkim, Darjeeling, Kalimpong, and diaspora communities across South Asia and the Gulf.',
    culturalHeritage: [
      { title: 'Kathmandu Valley Wood & Brick Craft', category: 'Architecture', detail: 'Multi-tiered pagoda temples and intricately carved wooden windows blending Himalayan and Indic motifs.' },
      { title: 'Lok Dohori Folk Song', category: 'Music', detail: 'Improvised call-and-response mountain folk duets accompanied by the madal drum and sarangi fiddle.' },
      { title: 'Dhaka Woven Textiles', category: 'Textiles', detail: 'Geometric hand-loomed cotton used for traditional topi caps and ceremonial shawls.' }
    ],
    relatedPeoples: ['hindustani', 'tibetans', 'bengalis', 'assamese'],
    references: [
      'Whelpton, J. (2005). A History of Nepal. Cambridge University Press.'
    ],
    match: {
      patterns: ['\\bnepali\\b', '\\bnepalese\\b', '\\bgorkha\\b', '\\bkhas\\b', '\\bdarjeeling\\b']
    }
  },
  {
    id: 'baloch',
    name: 'Baloch',
    nativeName: 'بلوچ',
    romanized: 'Balōč',
    direction: 'rtl',
    region: 'South Asia',
    languageFamily: 'Indo-European (Northwestern Iranian)',
    primaryLanguageCodes: ['bal'],
    color: '#c27e48',
    image: '',
    imageCaption: '',
    populationEstimate: '~10–15 million',
    homeland: 'Balochistan (Southwestern Pakistan, Southeastern Iran, Southern Afghanistan)',
    writingTradition: 'Perso-Arabic Balochi script',
    overview: 'The Baloch are a Northwestern Iranian people inhabiting the arid mountain plateaus and Arabian Sea coast of Balochistan, renowned for heroic oral ballads, intricate mirror-work embroidery, and nomadic pastoral traditions.',
    originsAndHistory: 'Migrating southeastward from the Caspian and Kirman regions during the medieval period, Baloch confederacies such as the Khanate of Kalat consolidated political and cultural identity across the Makran coast and Sulaiman mountains.',
    geographyAndSubregions: 'Spans Pakistani Balochistan, Iran’s Sistan and Baluchestan province, Nimruz and Helmand in southern Afghanistan, and historic coastal communities in Oman and the Gulf.',
    culturalHeritage: [
      { title: 'Balochi Needlecraft (Doch)', category: 'Textiles', detail: 'Fine geometric hand-embroidery adorning women’s garments with distinct regional stitch vocabularies.' },
      { title: 'Suroz & Dambura Ballads', category: 'Music', detail: 'Epic oral poetry and trance-healing music performed on bowed suroz fiddles and plucked lutes.' },
      { title: 'Balochmayar Code', category: 'Social Heritage', detail: 'Customary ethos emphasizing hospitality, sanctuary, and reciprocal honor.' }
    ],
    relatedPeoples: ['persians', 'pashtuns', 'sindhi', 'kurds'],
    references: [
      'Spooner, B. (2012). Balochi: Towards a Biography of the Language. In Language Policy and Language Conflict in Afghanistan and Its Neighbors.'
    ],
    match: {
      patterns: ['\\bbaloch\\b', '\\bbaluchi\\b', '\\bbaluch\\b', '\\bmakrani\\b']
    }
  },
  {
    id: 'kashmiri',
    name: 'Kashmiri',
    nativeName: 'کٲشُر · कॉशुर',
    romanized: 'Kōshur',
    direction: 'rtl',
    region: 'South Asia',
    languageFamily: 'Indo-European (Dardic Indo-Aryan)',
    primaryLanguageCodes: ['ks'],
    color: '#5a8fb8',
    image: '',
    imageCaption: '',
    populationEstimate: '~7–8 million',
    homeland: 'Kashmir Valley (Western Himalayas)',
    writingTradition: 'Perso-Arabic Kashmiri script, Devanagari, historically Sharada',
    overview: 'The Kashmiri people are a Dardic Indo-Aryan people of the high-altitude Kashmir Valley, famed for centuries of philosophical scholarship, Sufi-Shaiva mysticism, and exquisite wool and papier-mâché craftsmanship.',
    originsAndHistory: 'Crossroads of Sanskrit philosophy, Mahayana Buddhism, Kashmiri Shaivism, and Central Asian Sufism, the valley forged a syncretic regional culture (Kashmiriyat) under the Karkota, Shah Mir, and Chak dynasties.',
    geographyAndSubregions: 'Centered in the Vale of Kashmir surrounded by the Pir Panjal and Great Himalayan ranges, with communities in Chenab valley, Jammu, Azad Kashmir, and northern Indian cities.',
    culturalHeritage: [
      { title: 'Pashmina & Kani Shawls', category: 'Textiles', detail: 'Hand-spun Himalayan cashmere woven with wooden bobbins into paisley motifs admired worldwide.' },
      { title: 'Sufiana Mausiqi & Santoor', category: 'Music', detail: 'Chamber music using the hammered hundred-string santoor accompanying poetry of Lal Ded and Nund Rishi.' },
      { title: 'Wazwan & Samovar Craft', category: 'Culinary & Craft', detail: 'Multi-course ceremonial banquets served alongside engraved copperware and saffron kahwa tea.' }
    ],
    relatedPeoples: ['punjabis', 'pashtuns', 'persians', 'tibetans'],
    references: [
      'Zutshi, C. (2004). Languages of Belonging: Islam, Regional Identity, and the Making of Kashmir. Oxford University Press.'
    ],
    match: {
      patterns: ['\\bkashmiri\\b']
    }
  },
  {
    id: 'santal',
    name: 'Santal & Munda Peoples',
    nativeName: 'ᱥᱟᱱᱛᱟᱲ',
    romanized: 'Sāntāṛ',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Austroasiatic (Munda)',
    primaryLanguageCodes: ['sat'],
    color: '#4e8f65',
    image: '',
    imageCaption: '',
    populationEstimate: '~10–22 million',
    homeland: 'Chota Nagpur Plateau (Jharkhand, Odisha, West Bengal, Bihar, Bangladesh)',
    writingTradition: 'Ol Chiki script (invented 1925 by Pandit Raghunath Murmu)',
    overview: 'The Santal, Munda, and Ho peoples are the largest Austroasiatic-speaking Indigenous (Adivasi) communities of eastern India, carrying deep forest-ecological knowledge, egalitarian village governance, and vibrant mural art.',
    originsAndHistory: 'Speakers of the westernmost branch of Austroasiatic, Munda peoples have inhabited eastern India’s forested plateaus for millennia; the 1855 Santal Hul uprising remains a landmark movement for Indigenous land rights.',
    geographyAndSubregions: 'Concentrated across the Santal Parganas and Chota Nagpur plateau of Jharkhand, northern Odisha, western West Bengal, eastern Bihar, Assam, and northwestern Bangladesh.',
    culturalHeritage: [
      { title: 'Ol Chiki Literary Movement', category: 'Writing System', detail: 'Indigenous alphabet designed specifically for Santali phonology, now officially recognized in India.' },
      { title: 'Sohrai Mural Painting', category: 'Visual Arts', detail: 'Polychrome natural-earth wall paintings celebrating harvest, cattle, and forest flora.' },
      { title: 'Karam & Baha Dances', category: 'Music & Dance', detail: 'Synchronized circle dances accompanied by tamak kettledrums, tumdak drums, and bamboo flutes.' }
    ],
    relatedPeoples: ['odia', 'bengalis', 'gond', 'bhil'],
    references: [
      'Rycroft, D. J., & Dasgupta, S. (2011). The Politics of Belonging in India: Becoming Adivasi. Routledge.'
    ],
    match: {
      patterns: ['\\bsantal\\b', '\\bsanthal\\b', '\\bmunda\\b', '\\bmundari\\b', '\\bho\\s+people\\b', '\\bkorku\\b', '\\bkharia\\b']
    }
  },
  {
    id: 'bhil',
    name: 'Bhil Peoples',
    nativeName: 'भील',
    romanized: 'Bhīl',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Indo-European (Bhil Indo-Aryan)',
    primaryLanguageCodes: ['bhb'],
    color: '#c76846',
    image: '',
    imageCaption: '',
    populationEstimate: '~17–21 million',
    homeland: 'Aravalli, Vindhya, and Satpura Ranges (Western & Central India)',
    writingTradition: 'Devanagari and Gujarati scripts (rich oral epic tradition)',
    overview: 'The Bhil peoples form one of India’s largest Indigenous (Adivasi) communities, historically famed as master archers and stewards of the forested hills spanning Rajasthan, Madhya Pradesh, Gujarat, and Maharashtra.',
    originsAndHistory: 'Mentioned in early Sanskrit and medieval Rajput chronicles as autonomous forest chiefs across the Aravalli and Vindhya corridors, Bhil communities maintain distinctive clan systems, oral cosmologies, and vibrant visual arts.',
    geographyAndSubregions: 'Inhabit southern Rajasthan (Banswara, Dungarpur, Udaipur), western Madhya Pradesh (Jhabua, Alirajpur, Dhar), eastern Gujarat, and northern Maharashtra.',
    culturalHeritage: [
      { title: 'Bhil Pithora & Dot-Art Painting', category: 'Visual Arts', detail: 'Ritualistic polychrome murals and canvas narratives built from rhythmic fields of luminous dots.' },
      { title: 'Gavri Dance-Drama', category: 'Performing Arts', detail: 'Forty-day monsoon ritual theatre combining masked satire, myth, and community bonding.' },
      { title: 'Bhagoria Festival', category: 'Festivals', detail: 'Spring harvest gathering famed for music, silver jewelry, and traditional courtship.' }
    ],
    relatedPeoples: ['gujarati', 'hindustani', 'marathi', 'gond', 'santal'],
    references: [
      'Deliège, R. (1985). The Bhils of Western India. National Publishing House.'
    ],
    match: {
      patterns: ['\\bbhil\\b', '\\bbhilala\\b', '\\bwagdi\\b', '\\bbareli\\b', '\\bgarasia\\b']
    }
  },
  {
    id: 'gond',
    name: 'Gond Peoples',
    nativeName: 'गोंड · Koitur',
    romanized: 'Kōitūr / Goṇḍ',
    direction: 'ltr',
    region: 'South Asia',
    languageFamily: 'Dravidian (South-Central)',
    primaryLanguageCodes: ['gon'],
    color: '#6b9454',
    image: '',
    imageCaption: '',
    populationEstimate: '~13–17 million',
    homeland: 'Gondwana (Central India: Madhya Pradesh, Chhattisgarh, Maharashtra, Telangana)',
    writingTradition: 'Devanagari, Masaram Gondi, and Gunjala Gondi scripts',
    overview: 'The Gond (self-designated Koitur) are the largest Dravidian-speaking Indigenous community of central India, whose historic homeland of Gondwana gave its name to the ancient southern supercontinent.',
    originsAndHistory: 'Between the 14th and 18th centuries, powerful Gond kingdoms—Garha-Mandla, Deogarh, Chanda, and Kherla—ruled central India, building fortified towns and waterworks before Mughal and Maratha expansion.',
    geographyAndSubregions: 'Spread across the Satpura highlands and Bastar forests of Madhya Pradesh, Chhattisgarh, eastern Maharashtra (Vidarbha), northern Telangana, and western Odisha.',
    culturalHeritage: [
      { title: 'Gond Pardhan Art', category: 'Visual Arts', detail: 'Internationally acclaimed paintings depicting mythic trees, animals, and spirits rendered with signature patterned infill.' },
      { title: 'Bana Fiddle Storytelling', category: 'Music & Oral Tradition', detail: 'Pardhan bards singing creation epics of Lingo Pen on the three-stringed bana.' },
      { title: 'Digna Courtyard Murals', category: 'Material Culture', detail: 'Geometric clay-and-chalk designs painted on home floors and walls for seasonal ceremonies.' }
    ],
    relatedPeoples: ['telugu', 'bhil', 'santal', 'marathi', 'hindustani'],
    references: [
      'Fürer-Haimendorf, C. von (1979). The Gonds of Andhra Pradesh. Vikas Publishing.'
    ],
    match: {
      patterns: ['\\bgond\\b', '\\bgondi\\b', '\\bmaria\\s+gond\\b', '\\bmuria\\b', '\\bkoya\\b', '\\bhalbi\\b']
    }
  },

  // ==================== CENTRAL, NORTH & WEST ASIA / CAUCASUS (12) ====================
  {
    id: 'kazakhs',
    name: 'Kazakhs',
    nativeName: 'Қазақтар',
    romanized: 'Qazaqtar',
    direction: 'ltr',
    region: 'Central Asia',
    languageFamily: 'Turkic (Kipchak)',
    primaryLanguageCodes: ['kk'],
    color: '#4fa3b8',
    image: 'ethno_kazakh_1796459738189.jpg',
    imageCaption: 'Traditional felt yurts (kiyiz üy) adorned with embroidered tapestries beneath the Tian Shan mountain steppe of Kazakhstan.',
    populationEstimate: '~17–19 million',
    homeland: 'Kazakh Steppe (Kazakhstan, Xinjiang, Western Mongolia, Southern Russia)',
    writingTradition: 'Cyrillic, Latin (transitioning), and Perso-Arabic (in China)',
    overview: 'The Kazakhs are a Kipchak Turkic people of the vast Eurasian steppe, historically renowned as master pastoral horsemen, oral poets, and golden-eagle hunters across Central Asia.',
    originsAndHistory: 'Crystallizing as a confederation of Turkic and Turko-Mongolic steppe tribes under the Kazakh Khanate in 1465 following the breakup of the Golden Horde, Kazakh society organized into three regional hordes (zhüz) spanning the Caspian to the Altai.',
    geographyAndSubregions: 'Form the majority in Kazakhstan with major historic communities in northern Xinjiang (Ili Kazakh Autonomous Prefecture), Bayan-Ölgii in western Mongolia, Uzbekistan, and southern Russia.',
    culturalHeritage: [
      { title: 'Kiyiz Üy (Felt Yurt) & Shyrdak', category: 'Architecture & Craft', detail: 'Portable lattice-and-felt dwellings decorated with appliquéd geometric wool carpets and woven bands.' },
      { title: 'Dombra Kui & Aitys Improvisation', category: 'Music & Poetry', detail: 'Two-stringed lute compositions and rapid-fire poetic duels celebrating steppe history.' },
      { title: 'Berkutchi Eagle Falconry', category: 'Living Heritage', detail: 'Centuries-old horseback hunting partnership with trained golden eagles in the Altai and Tian Shan.' }
    ],
    relatedPeoples: ['kyrgyz', 'uzbeks', 'mongols', 'tatars', 'uyghurs', 'turkmen'],
    references: [
      'Olcott, M. B. (1995). The Kazakhs. Hoover Institution Press.'
    ],
    match: {
      patterns: ['\\bkazakhs?\\b', '\\bqazaqs?\\b']
    }
  },
  {
    id: 'uzbeks',
    name: 'Uzbeks',
    nativeName: 'Oʻzbeklar · Ўзбеклар',
    romanized: 'Oʻzbeklar',
    direction: 'ltr',
    region: 'Central Asia',
    languageFamily: 'Turkic (Karluk)',
    primaryLanguageCodes: ['uz'],
    color: '#3f8eb5',
    image: '',
    imageCaption: '',
    populationEstimate: '~35–38 million',
    homeland: 'Transoxiana / Uzbekistan, Northern Afghanistan, and Fergana Valley',
    writingTradition: 'Latin and Cyrillic (historically Chagatai Perso-Arabic)',
    overview: 'The Uzbeks are the most populous Turkic people of Central Asia, heir to the legendary Silk Road oasis civilizations of Samarkand, Bukhara, Khiva, and the Fergana Valley.',
    originsAndHistory: 'Blending settled Turkic and Sogdian-Iranian oasis populations of the Timurid Renaissance with Kipchak Uzbek confederations led by Muhammad Shaybani around 1500, Uzbek culture fused Chagatai Turkic literature with Persianate science and architecture.',
    geographyAndSubregions: 'Centered in Uzbekistan with large historic communities in northern Afghanistan, southern Kyrgyzstan (Osh), Tajikistan, southern Kazakhstan, and Turkmenistan.',
    culturalHeritage: [
      { title: 'Timurid Turquoise Tile Architecture', category: 'Architecture', detail: 'Ribbed azure domes, majolica madrasas, and Registan squares of Samarkand and Bukhara.' },
      { title: 'Ikat (Abrbandi) & Suzani Embroidery', category: 'Textiles', detail: 'Silk-and-cotton resist-dyed fabrics of Margilan and floral embroidered wedding hangings.' },
      { title: 'Shashmaqam Classical Suite', category: 'Music', detail: 'Six-mode urban court music tradition shared with Tajik masters on tanbur and dutar.' }
    ],
    relatedPeoples: ['kazakhs', 'uyghurs', 'persians', 'turkmen', 'kyrgyz'],
    references: [
      'Khalid, A. (2021). Central Asia: A New History from the Imperial Conquests to the Present. Princeton University Press.'
    ],
    match: {
      patterns: ['\\buzbeks?\\b', '\\bozbek\\b']
    }
  },
  {
    id: 'uyghurs',
    name: 'Uyghurs',
    nativeName: 'ئۇيغۇرلار',
    romanized: 'Uyghurlar',
    direction: 'rtl',
    region: 'Central Asia',
    languageFamily: 'Turkic (Karluk)',
    primaryLanguageCodes: ['ug'],
    color: '#4aa3a3',
    image: '',
    imageCaption: '',
    populationEstimate: '~12–13 million',
    homeland: 'Tarim Basin & Xinjiang (Northwestern China) and Central Asia',
    writingTradition: 'Perso-Arabic Uyghur script (historically Old Uyghur alphabet)',
    overview: 'The Uyghurs are a Karluk Turkic oasis people of the Tarim Basin along the historic Silk Road, closely tied culturally and linguistically to the Uzbeks and shaped by centuries of caravan trade between China, Central Asia, and Persia.',
    originsAndHistory: 'Heirs to the medieval Uyghur Khaganate, the Kingdom of Qocho (which transmitted the Old Uyghur script to the Mongols), and the Karakhanid and Yarkent oasis states centered on Kashgar, Turpan, and Khotan.',
    geographyAndSubregions: 'Concentrated in the oasis towns ringing the Taklamakan Desert—Kashgar, Hotan, Aksu, Turpan, Kumul, and Ghulja—with diaspora communities in Kazakhstan, Kyrgyzstan, and Turkey.',
    culturalHeritage: [
      { title: 'Twelve Muqam Classical Suites', category: 'Music', detail: 'Monumental cycle of sung poetry, dance, and instrumental suites UNESCO-listed as Intangible Heritage.' },
      { title: 'Atlas Silk & Doppa Caps', category: 'Textiles', detail: 'Cloud-patterned ikat silk and four-cornered embroidered skullcaps with distinct oasis patterns.' },
      { title: 'Karez Subterranean Irrigation', category: 'Engineering', detail: 'Gravity-fed underground aqueducts channeling snowmelt across arid desert basins.' }
    ],
    relatedPeoples: ['uzbeks', 'kazakhs', 'kyrgyz', 'hui', 'mongols'],
    references: [
      'Millward, J. A. (2021). Eurasian Crossroads: A History of Xinjiang. Columbia University Press.'
    ],
    match: {
      patterns: ['\\buyghurs?\\b', '\\buighurs?\\b', '\\buigur\\b']
    }
  },
  {
    id: 'azerbaijanis',
    name: 'Azerbaijanis',
    nativeName: 'Azərbaycanlılar · آذربایجانلیلار',
    romanized: 'Azərbaycanlılar',
    direction: 'ltr',
    region: 'West Asia & Caucasus',
    languageFamily: 'Turkic (Oghuz)',
    primaryLanguageCodes: ['az'],
    color: '#3e92b5',
    image: '',
    imageCaption: '',
    populationEstimate: '~30–35 million',
    homeland: 'Azerbaijan and Iranian Azerbaijan (South Caucasus & Northwestern Iran)',
    writingTradition: 'Latin (Republic of Azerbaijan) and Perso-Arabic (Iran)',
    overview: 'The Azerbaijanis (Azeris) are an Oghuz Turkic people straddling the South Caucasus and northwestern Iran, uniting Turkic linguistic heritage with deep Persianate literary, musical, and culinary traditions.',
    originsAndHistory: 'Formed through the settlement of Oghuz Turkic tribes among ancient Caucasian Albanian and Iranian populations from the 11th century onward, Azerbaijanis played a central role in founding the Safavid dynasty (1501) and later split between Russian and Qajar spheres in the 19th century.',
    geographyAndSubregions: 'Unifies the Republic of Azerbaijan (Baku, Ganja, Nakhchivan) with Iranian Azerbaijan (Tabriz, Ardabil, Urmia, Zanjan) as well as communities in Georgia, Dagestan, and eastern Turkey.',
    culturalHeritage: [
      { title: 'Mugham & Ashiq Bards', category: 'Music', detail: 'Improvised modal vocal suites accompanied by tar and kamancha, alongside storytelling minstrels.' },
      { title: 'Azerbaijani & Tabriz Carpet Weaving', category: 'Craft', detail: 'Knotted wool and silk rugs famed for medallion, dragon, and geometric Shirvan and Quba designs.' },
      { title: 'Fuzuli & Nizami Literary Legacy', category: 'Literature', detail: 'Classical lyric and epic poetry uniting Turkic and Persian poetic traditions.' }
    ],
    relatedPeoples: ['turks', 'persians', 'armenians', 'georgians', 'turkmen'],
    references: [
      'Swietochowski, T. (1995). Russia and Azerbaijan: A Borderland in Transition. Columbia University Press.'
    ],
    match: {
      patterns: ['\\bazerbaijanis?\\b', '\\bazeris?\\b', '\\bqashqai\\b', '\\bshahsevan\\b']
    }
  },
  {
    id: 'turkmen',
    name: 'Turkmen',
    nativeName: 'Türkmenler',
    romanized: 'Türkmenler',
    direction: 'ltr',
    region: 'Central Asia',
    languageFamily: 'Turkic (Oghuz)',
    primaryLanguageCodes: ['tk'],
    color: '#b84b44',
    image: '',
    imageCaption: '',
    populationEstimate: '~8–9 million',
    homeland: 'Turkmenistan, Northeastern Iran, Northwestern Afghanistan',
    writingTradition: 'Latin and Perso-Arabic scripts',
    overview: 'The Turkmen are an Oghuz Turkic people of the Karakum Desert and Caspian littoral, celebrated worldwide for Akhal-Teke horses, crimson tribal carpets, and nomadic equestrian heritage.',
    originsAndHistory: 'Descended from Oghuz clans that remained east of the Caspian Sea after the Seljuk migrations, tribal confederations including the Teke, Yomud, Ersari, and Salor maintained autonomous oasis and steppe life until Russian annexation in the late 19th century.',
    geographyAndSubregions: 'Centered in Turkmenistan with major traditional populations across Iranian Turkmen Sahra (Golestan), northern Afghanistan, and historically in Iraq and Syria.',
    culturalHeritage: [
      { title: 'Turkmen Göl Carpets', category: 'Textiles', detail: 'Finely knotted deep-madder wool rugs bearing distinctive octagonal tribal emblems (göl).' },
      { title: 'Akhal-Teke Horse Breeding', category: 'Equestrian Heritage', detail: 'Ancient metallic-sheened desert steeds bred for speed and endurance across the Karakum.' },
      { title: 'Dutar & Bakhshi Epics', category: 'Music & Poetry', detail: 'Ballads of national poet Magtymguly Pyragy sung to the two-stringed dutar.' }
    ],
    relatedPeoples: ['turks', 'azerbaijanis', 'uzbeks', 'kazakhs', 'persians'],
    references: [
      'Edgar, A. L. (2004). Tribal Nation: The Making of Soviet Turkmenistan. Princeton University Press.'
    ],
    match: {
      patterns: ['\\bturkmen\\b', '\\bturkomans?\\b']
    }
  },
  {
    id: 'kyrgyz',
    name: 'Kyrgyz',
    nativeName: 'Кыргыздар',
    romanized: 'Kyrgyzdar',
    direction: 'ltr',
    region: 'Central Asia',
    languageFamily: 'Turkic (Kipchak)',
    primaryLanguageCodes: ['ky'],
    color: '#c95244',
    image: '',
    imageCaption: '',
    populationEstimate: '~6–7 million',
    homeland: 'Tian Shan & Pamir Mountains (Kyrgyzstan, Western China, Tajikistan)',
    writingTradition: 'Cyrillic and Perso-Arabic (in Xinjiang)',
    overview: 'The Kyrgyz are a highland Kipchak Turkic people of the Tian Shan and Pamir ranges, renowned for transhumant alpine pastoralism and one of the longest oral epics in human history.',
    originsAndHistory: 'Historically associated with the Yenisei Kyrgyz Khaganate of southern Siberia before consolidating in the Tian Shan highlands during the 15th–16th centuries, Kyrgyz clans preserved mountain autonomy through mobile jailoo summer pastures.',
    geographyAndSubregions: 'Form the majority in Kyrgyzstan with historic mountain communities in Xinjiang’s Kizilsu Kyrgyz Prefecture, the Afghan Wakhan Corridor, Tajikistan, and Uzbekistan.',
    culturalHeritage: [
      { title: 'Epic of Manas', category: 'Oral Literature', detail: 'Half-million-line heroic cycle recited from memory by master manaschi bards.' },
      { title: 'Shyrdak & Ala-Kiyiz Felt Craft', category: 'Craft', detail: 'Bold interlocking mosaic felt carpets symbolizing mountain peaks, ibex horns, and water.' },
      { title: 'Komuz Lute & Alpine Games', category: 'Music & Sport', detail: 'Three-stringed fretless apricot-wood lute music alongside horseback kok-boru and archery.' }
    ],
    relatedPeoples: ['kazakhs', 'uzbeks', 'uyghurs', 'mongols'],
    references: [
      'Prior, D. (2006). The Shabdan Baatyr Codex: Epic and the Writing of Northern Kirghiz History. Brill.'
    ],
    match: {
      patterns: ['\\bkyrgyz\\b', '\\bkirghiz\\b', '\\bkirgiz\\b']
    }
  },
  {
    id: 'armenians',
    name: 'Armenians',
    nativeName: 'Հայեր',
    romanized: 'Hayer',
    direction: 'ltr',
    region: 'West Asia & Caucasus',
    languageFamily: 'Indo-European (Armenian branch)',
    primaryLanguageCodes: ['hy'],
    color: '#c45a46',
    image: '',
    imageCaption: '',
    populationEstimate: '~8–10 million',
    homeland: 'Armenian Highlands (Armenia and historic Eastern Anatolia)',
    writingTradition: 'Armenian alphabet (devised 405 CE by Mesrop Mashtots)',
    overview: 'The Armenians are an ancient people of the Armenian Highlands speaking an independent branch of the Indo-European family, with an unbroken literary, architectural, and artistic heritage spanning three millennia.',
    originsAndHistory: 'Emerging in the wake of the Iron Age Kingdom of Urartu, Armenia became the first state to adopt Christianity around 301 CE and invented its own alphabet in 405 CE; following the 1915 genocide, a global diaspora took root alongside the Republic of Armenia.',
    geographyAndSubregions: 'Centered in the Republic of Armenia (Yerevan, Ararat valley, Syunik) with major historic diaspora communities in Russia, the United States, France, Lebanon, Iran, and Georgia.',
    culturalHeritage: [
      { title: 'Khachkar Stone Crosses', category: 'Sculpture', detail: 'Intricately lacelike volcanic tuff memorial steles carved with botanical and geometric rosettes.' },
      { title: 'Duduk & Sacred Polyphony', category: 'Music', detail: 'Double-reed apricot-wood flute music and liturgical chants collected by Komitas Vardapet.' },
      { title: 'Monastic Tuff Architecture', category: 'Architecture', detail: 'Conical-domed medieval mountain monasteries such as Tatev, Geghard, and Noravank.' }
    ],
    relatedPeoples: ['georgians', 'azerbaijanis', 'kurds', 'greeks', 'persians'],
    references: [
      'Hovannisian, R. G. (Ed.). (1997). The Armenian People from Ancient to Modern Times. St. Martin’s Press.'
    ],
    match: {
      patterns: ['\\barmenians?\\b', '\\bhemshin\\b']
    }
  },
  {
    id: 'georgians',
    name: 'Georgians',
    nativeName: 'ქართველები',
    romanized: 'Kartvelebi',
    direction: 'ltr',
    region: 'West Asia & Caucasus',
    languageFamily: 'Kartvelian',
    primaryLanguageCodes: ['ka'],
    color: '#b8424d',
    image: '',
    imageCaption: '',
    populationEstimate: '~4–5 million',
    homeland: 'Georgia (South Caucasus)',
    writingTradition: 'Georgian scripts (Mkhedruli, Asomtavruli, Nuskhuri)',
    overview: 'The Georgians (Kartvelebi) are the primary Kartvelian-speaking people of the South Caucasus, stewarding an 8,000-year winemaking tradition, UNESCO-listed polyphonic singing, and three indigenous scripts.',
    originsAndHistory: 'Heirs to the classical kingdoms of Colchis and Iberia, Georgia experienced a medieval Golden Age under King David IV and Queen Tamar (11th–13th centuries) that produced Shota Rustaveli’s epic The Knight in the Panther’s Skin.',
    geographyAndSubregions: 'Inhabit Georgia’s mountain and valley provinces—Kartli, Kakheti, Imereti, Samegrelo, Svaneti, Adjara, and Guria—with historic communities in northeastern Turkey and Iran (Fereydan).',
    culturalHeritage: [
      { title: 'Georgian Polyphonic Singing', category: 'Music', detail: 'Three-voice harmonic vocal traditions spanning mountain ballads, liturgical hymns, and feast songs.' },
      { title: 'Qvevri Clay-Vessel Winemaking', category: 'Culinary Heritage', detail: 'Eight-millennia-old subterranean terracotta fermentation producing amber skin-contact wines.' },
      { title: 'Supra Feast & Svaneti Towers', category: 'Social & Architecture', detail: 'Toastmaster-led communal banquets and medieval defensive stone towers in the High Caucasus.' }
    ],
    relatedPeoples: ['armenians', 'azerbaijanis', 'greeks', 'russians'],
    references: [
      'Rayfield, D. (2012). Edge of Empires: A History of Georgia. Reaktion Books.'
    ],
    match: {
      patterns: ['\\bgeorgians?\\b', '\\bmingrelians?\\b', '\\bsvans?\\b', '\\blaz\\b', '\\badjarians?\\b']
    }
  },
  {
    id: 'tatars',
    name: 'Tatars & Bashkirs',
    nativeName: 'Татарлар · Башҡорттар',
    romanized: 'Tatarlar / Başqorttar',
    direction: 'ltr',
    region: 'Eastern Europe & North Asia',
    languageFamily: 'Turkic (Kipchak)',
    primaryLanguageCodes: ['tt'],
    color: '#4e9c82',
    image: '',
    imageCaption: '',
    populationEstimate: '~7–8 million',
    homeland: 'Volga-Ural Region, Crimea, and Western Siberia',
    writingTradition: 'Cyrillic (historically Arabic İske İmlä and Latin)',
    overview: 'The Tatars and closely related Bashkirs are Kipchak Turkic peoples of the Volga-Ural basin, Crimea, and Siberia, bridging Eurasian steppe heritage with Islamic scholarship and urban commerce.',
    originsAndHistory: 'Descended from Volga Bulgars, Kipchak tribes, and successor khanates of the Golden Horde (Kazan, Astrakhan, Crimea, Sibir), Volga Tatars later pioneered the 19th-century Jadid modernist educational movement across Eurasia.',
    geographyAndSubregions: 'Concentrated in Tatarstan and Bashkortostan along the Volga and southern Urals, alongside Crimean Tatars and Siberian Tatar communities.',
    culturalHeritage: [
      { title: 'Sabantuy Plough Festival', category: 'Festivals', detail: 'Annual post-sowing celebration of folk wrestling (köräş), horse racing, and accordion music.' },
      { title: 'Leather Mosaic (Ichigi) & Silverwork', category: 'Craft', detail: 'Polychrome stitched leather boots and filigree jewelry of Kazan artisans.' },
      { title: 'Bashkir Kurai & Ural-Batyr Epic', category: 'Music & Oral Lore', detail: 'End-blown reed flute music and heroic steppe mythology of the southern Urals.' }
    ],
    relatedPeoples: ['kazakhs', 'russians', 'turks', 'uzbeks'],
    references: [
      'Rorlich, A.-A. (1986). The Volga Tatars: A Profile in National Resilience. Hoover Institution Press.'
    ],
    match: {
      patterns: ['\\btatars?\\b', '\\bbashkirs?\\b', '\\bchuvash\\b']
    }
  },
  {
    id: 'yakuts',
    name: 'Sakha (Yakuts)',
    nativeName: 'Сахалар',
    romanized: 'Sakhalar',
    direction: 'ltr',
    region: 'North Asia',
    languageFamily: 'Turkic (Siberian)',
    primaryLanguageCodes: ['sah'],
    color: '#5b8cc4',
    image: '',
    imageCaption: '',
    populationEstimate: '~500,000',
    homeland: 'Sakha Republic / Yakutia (Northeastern Siberia)',
    writingTradition: 'Cyrillic Sakha alphabet',
    overview: 'The Sakha (Yakuts) are the northernmost Turkic people on Earth, adapting steppe cattle- and horse-herding traditions to the subarctic permafrost valleys of the Lena River.',
    originsAndHistory: 'Migrating northward from the Lake Baikal region between the 13th and 15th centuries, the Sakha introduced ironworking, dairy pastoralism, and epic oral poetry into the Siberian taiga while coexisting with Evenki and Yukaghir neighbors.',
    geographyAndSubregions: 'Inhabit the vast Sakha Republic (Yakutia) across the Lena, Aldan, and Vilyuy river basins, encompassing the coldest permanently inhabited settlements on Earth.',
    culturalHeritage: [
      { title: 'Olonkho Heroic Epic', category: 'Oral Literature', detail: 'UNESCO-recognized sung cosmological epics performed solo without instruments.' },
      { title: 'Yhyakh Summer Solstice Festival', category: 'Festivals', detail: 'New Year gathering featuring circle osuokhai dance, fermented mare’s milk (kymys), and sun-greeting rites.' },
      { title: 'Khomus Jaw Harp & Silver Craft', category: 'Music & Craft', detail: 'Virtuosic forged steel jaw-harp playing paired with intricate engraved silver regalia.' }
    ],
    relatedPeoples: ['tungusic-siberian', 'mongols', 'kazakhs', 'russians'],
    references: [
      'Crate, S. A. (2006). Cows, Kin, and Globalization: An Ethnography of Sustainability. AltaMira Press.'
    ],
    match: {
      patterns: ['\\byakuts?\\b', '\\bsakha\\b', '\\bdolgans?\\b']
    }
  },
  {
    id: 'tungusic-siberian',
    name: 'Siberian Taiga & Tundra Peoples',
    nativeName: 'Эвэнкил · Луораветлан',
    romanized: 'Evenkil / Luoravetlan',
    direction: 'ltr',
    region: 'North Asia',
    languageFamily: 'Tungusic, Uralic & Chukotko-Kamchatkan',
    primaryLanguageCodes: [],
    color: '#6e94a8',
    image: '',
    imageCaption: '',
    populationEstimate: '~500,000–700,000',
    homeland: 'Siberian Taiga, Ural North, and Russian Far East',
    writingTradition: 'Cyrillic orthographies and rich oral shamanic traditions',
    overview: 'Encompasses the Indigenous reindeer-herding, hunting, and riverine peoples of northern Eurasia—including the Evenki, Even, Chukchi, Komi, Nenets, Khanty, Mansi, and Nanai—who sustain boreal and Arctic ecological lifeways across millions of square kilometers.',
    originsAndHistory: 'Developing specialized boreal mobility with snowshoes, birchbark canoes, and domesticated saddle-and-sledge reindeer, these peoples maintained vast trade and kinship corridors from the Pechora and Ob basins to the Bering Strait.',
    geographyAndSubregions: 'Span the Komi taiga, Yamal and Ob tundra, Central Siberian Plateau (Evenkia), Amur River basin, Inner Mongolia (Ewenki), and Chukotka peninsula.',
    culturalHeritage: [
      { title: 'Reindeer Pastoralism & Chum Dwellings', category: 'Living Heritage', detail: 'Seasonal migration with herds and conical hide-or-birchbark tents adapted to extreme cold.' },
      { title: 'Beaded Parkas & Birchbark Carving', category: 'Material Culture', detail: 'Geometric reindeer-fur appliqué, fish-skin textiles of the Amur, and incised birchbark vessels.' },
      { title: 'Frame-Drum Oral Cosmology', category: 'Music & Oral Lore', detail: 'Throat-singing, animal-imitation songs, and ancestral narratives celebrating reciprocity with the taiga.' }
    ],
    relatedPeoples: ['yakuts', 'inuit', 'sami', 'mongols', 'russians'],
    references: [
      'Forsyth, J. (1992). A History of the Peoples of Siberia. Cambridge University Press.'
    ],
    match: {
      patterns: [
        '\\bevenki\\b',
        '\\bewenki\\b',
        '\\beven\\b',
        '\\bchukchi\\b',
        '\\bkomi\\b',
        '\\bnenets\\b',
        '\\bkhanty\\b',
        '\\bmansi\\b',
        '\\bnanai\\b',
        '\\bkoryak\\b',
        '\\bselkup\\b',
        '\\bnivkh\\b',
        '\\budege\\b',
        '\\borochon\\b',
        '\\byukaghir\\b'
      ]
    }
  },
  {
    id: 'hui',
    name: 'Hui',
    nativeName: '回族',
    romanized: 'Huízú',
    direction: 'ltr',
    region: 'East Asia',
    languageFamily: 'Sino-Tibetan (Sinitic)',
    primaryLanguageCodes: ['zh'],
    color: '#469e7c',
    image: '',
    imageCaption: '',
    populationEstimate: '~11.5–12 million',
    homeland: 'Ningxia, Gansu, Qinghai, Yunnan, and urban quarters across China',
    writingTradition: 'Chinese characters (and historic Xiao’erjing Arabic script)',
    overview: 'The Hui are a Chinese-speaking Muslim ethnoreligious group distributed across China, blending Silk Road Persian, Arab, and Central Asian ancestry with deep Chinese literary, architectural, and culinary traditions.',
    originsAndHistory: 'Formed during the Tang, Song, and especially Yuan dynasties as Central Asian and Middle Eastern merchants, astronomers, and artisans settled in China and intermarried locally, Hui scholars during the Ming–Qing eras synthesized Islamic theology with Confucian thought in the Han Kitab.',
    geographyAndSubregions: 'Concentrated in Ningxia Hui Autonomous Region, Gansu (Linxia), Qinghai, Xinjiang, Henan, and Yunnan, plus historic Dungan communities in Kazakhstan and Kyrgyzstan.',
    culturalHeritage: [
      { title: 'Sino-Islamic Mosque Architecture', category: 'Architecture', detail: 'Timber-bracketed courtyard mosques such as Xi’an Great Mosque blending pagoda eaves with Arabic calligraphy.' },
      { title: 'Lanzhou Hand-Pulled Noodles & Halal Cuisine', category: 'Culinary Heritage', detail: 'Artisanal lamian beef noodles, spiced lamb dishes, and fragrant eight-treasure tea.' },
      { title: 'Hua’er Folk Songs & Martial Arts', category: 'Music & Culture', detail: 'High-pitched northwestern mountain ballads and traditional Bajiquan and Xinyiliuhequan schools.' }
    ],
    relatedPeoples: ['han-chinese', 'uyghurs', 'persians', 'arabs'],
    references: [
      'Gladney, D. C. (1996). Muslim Chinese: Ethnic Nationalism in the People’s Republic. Harvard University Press.'
    ],
    match: {
      patterns: ['\\bhui\\b', '\\bdungans?\\b'],
      excludePatterns: ['\\bhui\\s*zhou\\b']
    }
  },

  // ==================== EAST & SOUTHEAST ASIA (10) ====================
  {
    id: 'thai',
    name: 'Thai & Tai-Lao Peoples',
    nativeName: 'คนไทย · ຄົນລາວ',
    romanized: 'Khon Thai / Khon Lao',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Kra-Dai (Southwestern Tai)',
    primaryLanguageCodes: ['th', 'lo'],
    color: '#d99a38',
    image: 'ethno_thai_1796459739241.jpg',
    imageCaption: 'Gilded Lanna teakwood temple eaves, handwoven Thai silk, and lotus reflecting pool at dawn in northern Thailand.',
    populationEstimate: '~85–95 million',
    homeland: 'Chao Phraya Basin, Khorat Plateau (Isaan), Northern Lanna, and Mekong Valley (Laos)',
    writingTradition: 'Thai, Lao, and Tai Tham scripts (Pallava-derived abugidas)',
    overview: 'The Thai, Isaan, Lanna, and Lao peoples form the Southwestern Tai cultural continuum of mainland Southeast Asia, united by tonal Kra-Dai languages, wet-rice riverine agriculture, and Theravada Buddhist temple life.',
    originsAndHistory: 'Migrating southward from the uplands of Guangxi and northern Vietnam during the first millennium CE, Tai polities including Sukhothai, Lan Na, Ayutthaya, and Lan Xang forged classical Southeast Asian statecraft, royal chronicles, and distinctive gilded temple architecture.',
    geographyAndSubregions: 'Encompasses Central Thai of the Chao Phraya plains, Isaan and Lao along the Mekong basin, Northern Thai (Lanna) around Chiang Mai, Southern Thai on the Malay Peninsula, and Shan/Dai kin in Myanmar and Yunnan.',
    culturalHeritage: [
      { title: 'Classical Dance-Drama & Mor Lam', category: 'Performing Arts', detail: 'Refined masked Khon performances of the Ramakien alongside lively Isaan–Lao khaen reed-organ ballads.' },
      { title: 'Matmi Ikat & Brocade Silk', category: 'Textiles', detail: 'Hand-dyed mudmee silk and gold-threaded pha sin skirts woven across northeastern and northern villages.' },
      { title: 'Aromatic Riverine Gastronomy', category: 'Culinary Heritage', detail: 'Delicate balance of lemongrass, galangal, chili, lime, and fermented fish across regional cuisines.' }
    ],
    relatedPeoples: ['khmer', 'bamar', 'kinh', 'malays', 'han-chinese'],
    references: [
      'Wyatt, D. K. (2003). Thailand: A Short History. Yale University Press.'
    ],
    match: {
      patterns: ['\\bthai\\b', '\\bisaan\\b', '\\bisan\\b', '\\blao\\b', '\\blaotians?\\b', '\\blanna\\b', '\\bshan\\b', '\\bdai\\b', '\\btai\\s+dam\\b', '\\btai\\s+lue\\b', '\\btai\\s+ya\\b'],
      excludePatterns: ['\\bmalay\\b']
    }
  },
  {
    id: 'bamar',
    name: 'Bamar (Burmese)',
    nativeName: 'ဗမာလူမျိုး',
    romanized: 'Bamā Lūmyō',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Sino-Tibetan (Tibeto-Burman)',
    primaryLanguageCodes: ['my'],
    color: '#c9723c',
    image: '',
    imageCaption: '',
    populationEstimate: '~35–38 million',
    homeland: 'Irrawaddy River Valley (Myanmar)',
    writingTradition: 'Burmese script (circular Mon-derived abugida)',
    overview: 'The Bamar are the majority Tibeto-Burman people of Myanmar, centered on the Irrawaddy river plains and heirs to the monumental temple city of Bagan.',
    originsAndHistory: 'Descending into the upper Irrawaddy basin by the 9th century CE, the Bamar established the Pagan (Bagan) Empire in 1044, adopting Theravada Buddhism and Mon-derived script before the later Toungoo and Konbaung dynasties.',
    geographyAndSubregions: 'Concentrated in the dry-zone heartland (Mandalay, Sagaing, Magway) and fertile Irrawaddy Delta (Yangon, Bago), bordering Shan, Karen, Kachin, Rakhine, Chin, and Mon regions.',
    culturalHeritage: [
      { title: 'Bagan Stupas & Lacquerware', category: 'Architecture & Craft', detail: 'Thousands of brick-and-gold pagodas alongside finely etched horsehair-and-bamboo yun lacquer vessels.' },
      { title: 'Saung-Gauk Harp & Hsaing Waing', category: 'Music', detail: 'Boat-shaped arched silk harp and circular tuned-drum orchestras.' },
      { title: 'Longyi & Thanaka Tradition', category: 'Living Heritage', detail: 'Woven acheik wave-pattern garments and cooling fragrant golden bark paste.' }
    ],
    relatedPeoples: ['thai', 'tibetans', 'assamese', 'khmer'],
    references: [
      'Thant Myint-U (2006). The River of Lost Footsteps: Histories of Burma. Farrar, Straus and Giroux.'
    ],
    match: {
      patterns: ['\\bbamar\\b', '\\bburmese\\b', '\\barakanese\\b', '\\brakhine\\b']
    }
  },
  {
    id: 'khmer',
    name: 'Khmer',
    nativeName: 'ជនជាតិខ្មែរ',
    romanized: 'Choncheat Khmaer',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austroasiatic (Khmeric)',
    primaryLanguageCodes: ['km'],
    color: '#b8853a',
    image: '',
    imageCaption: '',
    populationEstimate: '~17–19 million',
    homeland: 'Lower Mekong Basin & Tonlé Sap (Cambodia, Southern Vietnam, Northeastern Thailand)',
    writingTradition: 'Khmer script (oldest dated Pallava-derived script in Southeast Asia)',
    overview: 'The Khmer are the principal Austroasiatic people of mainland Southeast Asia, builders of Angkor Wat and stewards of a classical architectural, sculptural, and dance legacy over two millennia old.',
    originsAndHistory: 'Following the maritime Funan and Chenla polities, the Khmer Empire (802–1431) engineered an immense hydraulic metropolis at Angkor that shaped temple architecture, court ritual, and script across mainland Southeast Asia.',
    geographyAndSubregions: 'Centered in Cambodia around the Tonlé Sap and Mekong floodplains, with long-established Khmer Krom communities in Vietnam’s Mekong Delta and Northern Khmer in Surin and Buriram, Thailand.',
    culturalHeritage: [
      { title: 'Angkorian Stone Architecture', category: 'Architecture', detail: 'Sandstone temple-mountains such as Angkor Wat and Bayon carved with narrative bas-reliefs.' },
      { title: 'Royal Ballet (Robam Preah Reach Trop)', category: 'Performing Arts', detail: 'Graceful gilded Apsara dance accompanied by pinpeat xylophone and gong ensembles.' },
      { title: 'Golden Silk Ikat (Sampot Hol)', category: 'Textiles', detail: 'Luminous tie-dyed twill silks woven with traditional diamond and temple motifs.' }
    ],
    relatedPeoples: ['thai', 'kinh', 'bamar', 'malays'],
    references: [
      'Chandler, D. (2008). A History of Cambodia. Westview Press.'
    ],
    match: {
      patterns: ['\\bkhmer\\b', '\\bcambodians?\\b']
    }
  },
  {
    id: 'malays',
    name: 'Malays',
    nativeName: 'Orang Melayu · اورڠ ملايو',
    romanized: 'Orang Melayu',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (Malayo-Polynesian)',
    primaryLanguageCodes: ['ms'],
    color: '#3e9480',
    image: '',
    imageCaption: '',
    populationEstimate: '~30–35 million',
    homeland: 'Malay Peninsula, Eastern Sumatra, Coastal Borneo, and Riau Archipelago',
    writingTradition: 'Latin (Rumi) and Perso-Arabic (Jawi) scripts',
    overview: 'The Malays are an Austronesian maritime people straddling the Strait of Malacca and South China Sea whose language became the historic trade lingua franca of the entire Indonesian–Malay archipelago.',
    originsAndHistory: 'Heirs to the seafaring Srivijaya Empire (7th–13th centuries) and the cosmopolitan Malacca Sultanate (1400–1511), Malay maritime courts fostered classical hikayat literature, Islamic jurisprudence, and spice-route diplomacy.',
    geographyAndSubregions: 'Form the majority in Peninsular Malaysia and Brunei, with major indigenous populations across eastern Sumatra, Riau, Bangka-Belitung, coastal Kalimantan, Singapore, and southern Thailand (Patani).',
    culturalHeritage: [
      { title: 'Pantun Quatrains & Hikayat', category: 'Literature', detail: 'UNESCO-listed rhyming four-line oral verse balancing nature imagery with wit and wisdom.' },
      { title: 'Songket Brocade & Keris Smithing', category: 'Material Culture', detail: 'Handwoven gold-and-silver silk cloths and pattern-welded ceremonial daggers.' },
      { title: 'Silat Martial Arts & Zapin Dance', category: 'Performing Arts', detail: 'Fluid combative choreography and rhythmic lute-and-rebana court dances.' }
    ],
    relatedPeoples: ['javanese', 'minangkabau', 'sundanese', 'bugis-makassar', 'filipinos'],
    references: [
      'Milner, A. (2008). The Malays. Wiley-Blackwell.'
    ],
    match: {
      patterns: ['\\bmalays?\\b', '\\bmelayu\\b', '\\bbanjar\\b', '\\bbruneian\\b', '\\bpatani\\b'],
      excludePatterns: ['\\bmalayalam\\b', '\\bmalayali\\b']
    }
  },
  {
    id: 'sundanese',
    name: 'Sundanese',
    nativeName: 'Urang Sunda · ᮅᮛᮀ ᮞᮥᮔ᮪ᮓ',
    romanized: 'Urang Sunda',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (Malayo-Polynesian)',
    primaryLanguageCodes: ['su'],
    color: '#4e9c68',
    image: '',
    imageCaption: '',
    populationEstimate: '~42–47 million',
    homeland: 'West Java & Banten (Tatar Sunda, Indonesia)',
    writingTradition: 'Latin and traditional Aksara Sunda script',
    overview: 'The Sundanese are the second-largest ethnic group in Indonesia, inhabiting the volcanic highlands and terraced valleys of West Java with a gentle, bamboo-acoustic musical culture and distinct Austronesian language.',
    originsAndHistory: 'Descendants of the ancient kingdoms of Tarumanagara, Sunda, and Pajajaran, Sundanese society embraced Islam from the 16th century while preserving highland agricultural traditions and classical poetic forms.',
    geographyAndSubregions: 'Concentrated in the Priangan highlands (Bandung, Garut, Tasikmalaya), Bogor, Cirebon borderlands, and Banten on western Java.',
    culturalHeritage: [
      { title: 'Angklung Bamboo Orchestra', category: 'Music', detail: 'UNESCO-recognized shaken bamboo-tube percussion ensembles requiring collective rhythmic interlocking.' },
      { title: 'Wayang Golek Wooden Puppets', category: 'Performing Arts', detail: 'Three-dimensional carved rod-puppet theatre accompanied by gamelan degung.' },
      { title: 'Suling & Kacapi Chamber Music', category: 'Music', detail: 'Meditative bamboo flute and zither duets evoking misty Priangan mountains.' }
    ],
    relatedPeoples: ['javanese', 'malays', 'madurese', 'minangkabau'],
    references: [
      'Ekadjati, E. S. (1995). Kebudayaan Sunda: Suatu Pendekatan Sejarah. Pustaka Jaya.'
    ],
    match: {
      patterns: ['\\bsundanese\\b', '\\bsunda\\b', '\\bbaduy\\b', '\\bbantenese\\b'],
      excludePatterns: ['\\bsundarbans\\b']
    }
  },
  {
    id: 'filipinos',
    name: 'Filipino Peoples (Tagalog, Visayan & Ilocano)',
    nativeName: 'Mga Pilipino',
    romanized: 'Pilipino',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (Philippine)',
    primaryLanguageCodes: ['tl', 'ceb'],
    color: '#488cc2',
    image: '',
    imageCaption: '',
    populationEstimate: '~115–120 million',
    homeland: 'Philippine Archipelago (Luzon, Visayas, Mindanao)',
    writingTradition: 'Latin script (historically Baybayin abugida)',
    overview: 'The Filipino peoples form a vibrant Austronesian archipelagic mosaic—led by Tagalog, Cebuano, Ilocano, Hiligaynon, Bicolano, Waray, Kapampangan, and Pangasinan communities—blending maritime Southeast Asian roots with Hispanic and Pacific influences.',
    originsAndHistory: 'Settled by Austronesian seafarers over 4,000 years ago who organized into coastal barangay polities trading with China, Borneo, and Maluku, the islands underwent three centuries of Spanish rule (1565–1898) before forging Asia’s first constitutional republic.',
    geographyAndSubregions: 'Span Luzon (Tagalog, Ilocano, Bicolano, Kapampangan, Pangasinan), the central Visayas (Cebuano, Hiligaynon, Waray), Mindanao, and a vast global maritime and healthcare diaspora.',
    culturalHeritage: [
      { title: 'Piña & Inabel Handweaving', category: 'Textiles', detail: 'Translucent pineapple-leaf barong textiles and geometric Ilocano cotton weaves.' },
      { title: 'Bayanihan & Fiesta Traditions', category: 'Social Heritage', detail: 'Communal mutual-aid ethos expressed in cooperative labor, choral music, and colorful patronal festivals.' },
      { title: 'Kulintang & Rondalla Music', category: 'Music', detail: 'Bronze gong ensembles in the south alongside plucked-string serenades and bamboo tinikling dance.' }
    ],
    relatedPeoples: ['malays', 'javanese', 'bugis-makassar', 'polynesians'],
    references: [
      'Scott, W. H. (1994). Barangay: Sixteenth-Century Philippine Culture and Society. Ateneo de Manila University Press.'
    ],
    match: {
      patterns: [
        '\\btagalog\\b',
        '\\bcebuano\\b',
        '\\bilocano\\b',
        '\\bhiligaynon\\b',
        '\\bbicolano\\b',
        '\\bbikol\\b',
        '\\bwaray\\b',
        '\\bkapampangan\\b',
        '\\bpampangan\\b',
        '\\bpangasinan\\b',
        '\\bvisayan\\b',
        '\\bbisaya\\b',
        '\\bfilipinos?\\b',
        '\\bilonggo\\b'
      ]
    }
  },
  {
    id: 'minangkabau',
    name: 'Minangkabau',
    nativeName: 'Urang Minang',
    romanized: 'Urang Minangkabau',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (Malayo-Polynesian)',
    primaryLanguageCodes: ['min'],
    color: '#c95c3e',
    image: '',
    imageCaption: '',
    populationEstimate: '~8–9 million',
    homeland: 'West Sumatra Highlands (Indonesia) and Negeri Sembilan (Malaysia)',
    writingTradition: 'Latin and Jawi scripts',
    overview: 'The Minangkabau of highland West Sumatra represent the world’s largest matrilineal society, harmonizing maternal lineage and property inheritance (adat) with devout Islamic learning and far-ranging merantau migration.',
    originsAndHistory: 'Centered historically on the highland Kingdom of Pagaruyung, Minangkabau traditions balance ancestral matrilineal governance with Islam through the maxim "adat is founded on sharia, sharia is founded on the Quran," producing many of modern Indonesia’s leading intellectuals.',
    geographyAndSubregions: 'Homeland in the volcanic Bukit Barisan valleys of West Sumatra (Padang, Bukittinggi), with historic settlements in Malaysia’s Negeri Sembilan and Padang restaurants across the archipelago.',
    culturalHeritage: [
      { title: 'Rumah Gadang Architecture', category: 'Architecture', detail: 'Timber clan longhouses crowned with dramatic upswept buffalo-horn (gonjong) roofs.' },
      { title: 'Padang Culinary Tradition', category: 'Culinary Heritage', detail: 'Slow-caramelized beef rendang and rich coconut-spice dishes served banquet-style.' },
      { title: 'Randai Folk Theatre & Silek', category: 'Performing Arts', detail: 'Circular musical drama weaving martial-arts movement, percussion, and sung proverbs.' }
    ],
    relatedPeoples: ['malays', 'javanese', 'sundanese', 'bugis-makassar'],
    references: [
      'Sanday, P. R. (2002). Women at the Center: Life in a Modern Matriarchy. Cornell University Press.'
    ],
    match: {
      patterns: ['\\bminangkabau\\b', '\\bminang\\b', '\\bpadang\\b']
    }
  },
  {
    id: 'bugis-makassar',
    name: 'Bugis & Makassar',
    nativeName: 'To Ugi · ᨈᨚ ᨕᨘᨁᨗ',
    romanized: 'To Ugi / Mangkasara',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (South Sulawesi)',
    primaryLanguageCodes: ['bug'],
    color: '#467ca8',
    image: '',
    imageCaption: '',
    populationEstimate: '~9–11 million',
    homeland: 'South Sulawesi (Indonesia) and Maritime Nusantara',
    writingTradition: 'Lontara script and Latin',
    overview: 'The Bugis and closely allied Makassar peoples of South Sulawesi are legendary master shipbuilders and navigators whose wooden phinisi schooners sailed from Sumatra to northern Australia for centuries.',
    originsAndHistory: 'Organizing powerful maritime kingdoms such as Bone, Wajo, Luwu, and Gowa-Tallo, Bugis-Makassar mariners compiled written maritime law codes, traded trepang with Aboriginal Australians in Arnhem Land, and preserved the monumental La Galigo epic.',
    geographyAndSubregions: 'Centered on the southwestern peninsula of Sulawesi with major trading communities across Kalimantan, Sumatra, Malaysia (Johor, Sabah), and Singapore.',
    culturalHeritage: [
      { title: 'Phinisi Two-Masted Schooners', category: 'Maritime Craft', detail: 'UNESCO-inscribed hand-built wooden sailing vessels still constructed without nails on Sulawesi beaches.' },
      { title: 'I La Galigo Creation Epic', category: 'Literature', detail: 'Vast Bugis mythic cycle written in Lontara script on palm-leaf manuscripts.' },
      { title: 'Siri’ na Pacce Ethos', category: 'Social Heritage', detail: 'Moral framework pairing personal dignity (siri’) with communal empathy and solidarity (pacce).' }
    ],
    relatedPeoples: ['malays', 'javanese', 'filipinos', 'aboriginal-australians'],
    references: [
      'Pelras, C. (1996). The Bugis. Blackwell Publishers.'
    ],
    match: {
      patterns: ['\\bbugis\\b', '\\bbuginese\\b', '\\bmakassar\\b', '\\bmakassarese\\b', '\\bmandar\\b']
    }
  },
  {
    id: 'madurese',
    name: 'Madurese',
    nativeName: 'Orèng Madhurâ',
    romanized: 'Orèng Madhurâ',
    direction: 'ltr',
    region: 'Southeast Asia',
    languageFamily: 'Austronesian (Malayo-Polynesian)',
    primaryLanguageCodes: ['mad'],
    color: '#c45e4b',
    image: '',
    imageCaption: '',
    populationEstimate: '~7.5–9 million',
    homeland: 'Madura Island and Eastern Java (Indonesia)',
    writingTradition: 'Latin (historically Javanese and Pegon scripts)',
    overview: 'The Madurese are Indonesia’s third-largest ethnic group, originating from arid Madura Island off northeastern Java and known for maritime enterprise, vibrant batik textiles, and ceremonial bull racing.',
    originsAndHistory: 'Long intertwined with the Majapahit and Mataram kingdoms of Java, Madurese seafarers and agriculturalists settled extensively across Java’s eastern Tapal Kuda (Horseshoe) coast and coastal Kalimantan.',
    geographyAndSubregions: 'Concentrated on Madura Island (Bangkalan, Sampang, Pamekasan, Sumenep) and eastern East Java (Surabaya, Probolinggo, Situbondo, Jember).',
    culturalHeritage: [
      { title: 'Karapan Sapi Bull Races', category: 'Festivals', detail: 'Adorned paired bulls racing across harvest arenas accompanied by saronen oboe music.' },
      { title: 'Batik Gentongan', category: 'Textiles', detail: 'Bold crimson and indigo wax-resist cloths aged in earthen jars for deep natural saturation.' },
      { title: 'Sate Madura & Maritime Boats', category: 'Culinary & Craft', detail: 'Iconic charcoal-grilled skewers with peanut sauce and colorful outrigger jukung fishing craft.' }
    ],
    relatedPeoples: ['javanese', 'sundanese', 'malays', 'bugis-makassar'],
    references: [
      'Jonge, H. de (1989). Madura in Four Ages. KITLV Press.'
    ],
    match: {
      patterns: ['\\bmadurese\\b', '\\bmadura\\b']
    }
  },
  {
    id: 'hmong-mien',
    name: 'Hmong & Miao Peoples',
    nativeName: 'Hmoob · 苗族',
    romanized: 'Hmoob / Miáo',
    direction: 'ltr',
    region: 'East & Southeast Asia',
    languageFamily: 'Hmong-Mien',
    primaryLanguageCodes: ['hmn'],
    color: '#7e63b8',
    image: '',
    imageCaption: '',
    populationEstimate: '~12–14 million',
    homeland: 'Guizhou, Yunnan, Hunan, and Mainland Southeast Asian Highlands',
    writingTradition: 'Romanized Popular Alphabet (RPA), Pahawh Hmong, and Pollard script',
    overview: 'The Hmong and broader Miao peoples speak languages of the independent Hmong-Mien family across the misty mountains of southern China and mainland Southeast Asia, celebrated for intricate textile story cloths, silver regalia, and reed-pipe music.',
    originsAndHistory: 'With ancient roots along the middle Yangtze basin, Hmong-Mien communities established terraced highland villages across Guizhou and Yunnan before migrations in the 18th–19th centuries into northern Vietnam, Laos, and Thailand, followed by a 20th-century global diaspora.',
    geographyAndSubregions: 'Centered in Guizhou, Hunan, Yunnan, and Guangxi in southern China, with highland communities across Laos, northern Vietnam, Thailand, Myanmar, and diaspora hubs in the United States and France.',
    culturalHeritage: [
      { title: 'Paj Ntaub Story Cloths & Batik', category: 'Textiles', detail: 'Fine reverse-appliqué, cross-stitch embroidery, and indigo hemp batik recording history and cosmology.' },
      { title: 'Qeej Bamboo Reed Pipe', category: 'Music', detail: 'Polyphonic six-pipe mouth organ played during acrobatic dances and ancestral ceremonies.' },
      { title: 'Silver Headdresses & New Year', category: 'Craft & Festivals', detail: 'Elaborately hammered Miao silver ornaments worn during harvest and courtship festivals.' }
    ],
    relatedPeoples: ['han-chinese', 'kinh', 'thai', 'bamar'],
    references: [
      'Tapp, N. (2001). The Hmong of China: Context, Agency, and the Imaginary. Brill.'
    ],
    match: {
      patterns: ['\\bhmong\\b', '\\bmiao\\b', '\\bhmub\\b', '\\bxong\\b', '\\byao\\b', '\\bmien\\b']
    }
  },

  // ==================== OCEANIA (2) ====================
  {
    id: 'aboriginal-australians',
    name: 'Aboriginal Australians',
    nativeName: 'First Nations of Australia',
    romanized: 'Aboriginal & Torres Strait Islander Peoples',
    direction: 'ltr',
    region: 'Oceania',
    languageFamily: 'Pama-Nyungan & Non-Pama-Nyungan Australian',
    primaryLanguageCodes: [],
    color: '#c46238',
    image: 'ethno_aboriginal_1796459740327.jpg',
    imageCaption: 'Ochre sandstone rock shelters and eucalyptus country across northern and central Australia, home to the world’s oldest continuous living cultures.',
    populationEstimate: '~1 million (250+ nations)',
    homeland: 'Continental Australia and Tasmania',
    writingTradition: 'Oral Songlines, rock art, and modern Latin orthographies',
    overview: 'Aboriginal Australians encompass more than 250 distinct First Nations—including Yolŋu, Arrernte, Warlpiri, Pitjantjatjara, Noongar, Wiradjuri, Tiwi, and Palawa—maintaining the longest continuous cultural connection to land on Earth.',
    originsAndHistory: 'Archaeological evidence confirms human presence in Sahul (Australia) for at least 65,000 years, during which First Nations developed continental fire-stick ecological stewardship, intricate kinship systems, aquaculture networks, and vast ceremonial trade routes.',
    geographyAndSubregions: 'Span every biome of the Australian continent from the tropical coasts of Arnhem Land and Kimberley to the Western and Central Deserts, temperate river basins, and Tasmania.',
    culturalHeritage: [
      { title: 'The Dreaming & Songlines', category: 'Cosmology & Navigation', detail: 'Interwoven oral songs mapping ancestral creation tracks, waterholes, and ecological law across the continent.' },
      { title: 'Ochre Rock, Bark & Desert Painting', category: 'Visual Arts', detail: 'Tens of thousands of years of rock art alongside contemporary Yolŋu rarrk cross-hatching and Western Desert acrylics.' },
      { title: 'Yidaki (Didgeridoo) & Cultural Burning', category: 'Music & Ecology', detail: 'Termite-hollowed eucalyptus wind instruments of northern Australia and regenerative mosaic fire management.' }
    ],
    relatedPeoples: ['polynesians', 'bugis-makassar'],
    references: [
      'Pascoe, B. (2014). Dark Emu. Magabala Books.',
      'Flood, J. (2006). The Original Australians: Story of the Aboriginal People. Allen & Unwin.'
    ],
    match: {
      patterns: [
        '\\baborigin',
        '\\bwarlpiri\\b',
        '\\bpitjantjatjara\\b',
        '\\barrernte\\b',
        '\\baranda\\b',
        '\\byolngu\\b',
        '\\btiwi\\b',
        '\\bnoongar\\b',
        '\\bnyungar\\b',
        '\\bwiradjuri\\b',
        '\\bmartu\\b',
        '\\bkriol\\b',
        '\\btorres\\s+strait\\b'
      ]
    }
  },
  {
    id: 'polynesians',
    name: 'Polynesians & Māori',
    nativeName: 'Tangata Whenua · Tagata Pasefika',
    romanized: 'Polynesian Peoples',
    direction: 'ltr',
    region: 'Oceania',
    languageFamily: 'Austronesian (Oceanic / Polynesian)',
    primaryLanguageCodes: ['mi', 'sm'],
    color: '#3a949e',
    image: '',
    imageCaption: '',
    populationEstimate: '~2–2.5 million',
    homeland: 'Polynesian Triangle (Aotearoa/New Zealand, Samoa, Tonga, Hawaiʻi, Tahiti, Rapa Nui)',
    writingTradition: 'Oral whakapapa genealogies and Latin orthographies',
    overview: 'The Polynesians—including Māori, Samoans, Tongans, Hawaiians, Tahitians, Cook Islanders, Marquesans, and Rapa Nui—are the descendants of history’s greatest open-ocean wayfinders, who settled a maritime triangle spanning over 20 million square kilometers of the Pacific.',
    originsAndHistory: 'Emerging from the Lapita cultural complex in Tonga and Samoa around 900 BCE, Polynesian navigators voyaged eastward aboard double-hulled waka canoes using star compasses, ocean swells, and bird flight, reaching Hawaiʻi, Rapa Nui, and Aotearoa by 1250–1300 CE.',
    geographyAndSubregions: 'Span Aotearoa (New Zealand), Samoa, American Samoa, Tonga, French Polynesia, the Cook Islands, Niue, Tuvalu, Tokelau, Hawaiʻi, Rapa Nui, and Pacific Rim diaspora communities.',
    culturalHeritage: [
      { title: 'Non-Instrument Celestial Wayfinding', category: 'Maritime Science', detail: 'Star-path and swell-pattern navigation across open ocean aboard double-hulled voyaging canoes.' },
      { title: 'Tā Moko, Tatau & Woodcarving', category: 'Visual Arts', detail: 'Sacred genealogical skin-marking traditions, carved Māori wharenui meeting houses, and tapa barkcloth.' },
      { title: 'Haka, Hula & Choral Harmony', category: 'Performing Arts', detail: 'Expressive ceremonial chant-dance preserving history, welcome, and ancestral memory.' }
    ],
    relatedPeoples: ['aboriginal-australians', 'filipinos', 'malays'],
    references: [
      'Kirch, P. V. (2017). On the Road of the Winds: An Archaeological History of the Pacific Islands. University of California Press.'
    ],
    match: {
      patterns: [
        '\\bmaori\\b',
        '\\bmāori\\b',
        '\\bsamoans?\\b',
        '\\btongans?\\b',
        '\\bhawaiians?\\b',
        '\\btahitians?\\b',
        '\\bpolynesians?\\b',
        '\\bniueans?\\b',
        '\\btuvaluans?\\b',
        '\\bmarquesans?\\b',
        '\\brapa\\s+nui\\b'
      ],
      excludePatterns: ['\\bcomorian\\b']
    }
  }
];

const targetPath = 'public/ethno/ethno_guides.json';
const json = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
const existingIds = new Set(json.guides.map(g => g.id));
let added = 0;
for (const entry of BATCH_1) {
  if (!existingIds.has(entry.id)) {
    json.guides.push(entry);
    existingIds.add(entry.id);
    added++;
  }
}
fs.writeFileSync(targetPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
console.log(`Batch 1 merged: +${added} guides (total: ${json.guides.length})`);
