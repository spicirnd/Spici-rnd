(() => {
  const SPIRITUALITY_CATEGORIES = [
    {
      id: 'Meditation & Mindfulness',
      label: '🧘 Meditation & Mindfulness',
      legacyAliases: ['Meditation', 'Mindfulness'],
      hashtags: ['#Meditation', '#Mindfulness', '#Dhyana', '#Focus', '#InnerPeace']
    },
    {
      id: 'Vedas & Upanishads',
      label: '🕉️ Vedas & Upanishads',
      legacyAliases: ['Vedas', 'Upanishads', 'Vedanta'],
      hashtags: ['#Vedas', '#Upanishads', '#Brahman', '#Atman', '#Vedanta']
    },
    {
      id: 'Bhagavad Gita',
      label: '📖 Bhagavad Gita',
      legacyAliases: ['Gita', 'Bhagavad Gita'],
      hashtags: ['#BhagavadGita', '#KarmaYoga', '#Krishna', '#Dharma', '#GitaWisdom']
    },
    {
      id: 'Ramayana & Mahabharata',
      label: '🏹 Ramayana & Mahabharata',
      legacyAliases: ['Ramayana', 'Mahabharata', 'Itihasa'],
      hashtags: ['#Ramayana', '#Mahabharata', '#Itihasa', '#Epics', '#Dharma']
    },
    {
      id: 'Puranas & Sacred Texts',
      label: '🔱 Puranas & Sacred Texts',
      legacyAliases: ['Puranas', 'Sacred Texts', 'Scriptures'],
      hashtags: ['#Puranas', '#SacredTexts', '#AncientWisdom', '#Scriptures', '#Tradition']
    },
    {
      id: 'Consciousness & Self',
      label: '🧠 Consciousness & Self',
      legacyAliases: ['Consciousness', 'Self Inquiry', 'Advaita'],
      hashtags: ['#Consciousness', '#SelfInquiry', '#Atman', '#Awareness', '#Advaita']
    },
    {
      id: 'Yoga & Pranayama',
      label: '🧘‍♂️ Yoga & Pranayama',
      legacyAliases: ['Yoga', 'Pranayama', 'Breathwork'],
      hashtags: ['#Yoga', '#Pranayama', '#Breathwork', '#Patanjali', '#Asana']
    },
    {
      id: 'Dharma & Philosophy',
      label: '⚖️ Dharma & Philosophy',
      legacyAliases: ['Dharma', 'Philosophy', 'Ethics'],
      hashtags: ['#Dharma', '#Philosophy', '#Vedanta', '#Samkhya', '#Ethics']
    },
    {
      id: 'Ayurveda & Healing',
      label: '🌿 Ayurveda & Healing',
      legacyAliases: ['Ayurveda', 'Healing', 'Holistic'],
      hashtags: ['#Ayurveda', '#Prana', '#HolisticHealing', '#Herbs', '#Doshas']
    },
    {
      id: 'Mantras & Sacred Sounds',
      label: '🎵 Mantras & Sacred Sounds',
      legacyAliases: ['Mantras', 'Nada Yoga', 'Chanting'],
      hashtags: ['#Mantras', '#NadaYoga', '#SacredSound', '#Om', '#Chanting']
    }
  ];

  const SCIENCE_CATEGORIES = [
    {
      id: 'Brain & Neuroscience',
      label: '🧠 Brain & Neuroscience',
      legacyAliases: ['Brain', 'Neuroscience'],
      hashtags: ['#Brain', '#Neurons', '#Neuroplasticity', '#Memory', '#Cognition']
    },
    {
      id: 'Quantum Physics',
      label: '⚛️ Quantum Physics',
      legacyAliases: ['Quantum', 'Quantum Physics'],
      hashtags: ['#QuantumPhysics', '#QuantumMechanics', '#Entanglement', '#WaveFunction', '#Physics']
    },
    {
      id: 'Space & Universe',
      label: '🌌 Space & Universe',
      legacyAliases: ['Space', 'Cosmology', 'Universe', 'Astrophysics'],
      hashtags: ['#Space', '#Cosmology', '#Universe', '#Astrophysics', '#Astronomy']
    },
    {
      id: 'Biology & Genetics',
      label: '🧬 Biology & Genetics',
      legacyAliases: ['Biology', 'Genetics', 'DNA', 'Evolution'],
      hashtags: ['#Biology', '#Genetics', '#DNA', '#Evolution', '#LifeScience']
    },
    {
      id: 'Scientific Research',
      label: '🔬 Scientific Research',
      legacyAliases: ['Research', 'Scientific Research', 'Studies'],
      hashtags: ['#Research', '#PeerReviewed', '#Experiments', '#Studies', '#Evidence']
    },
    {
      id: 'Psychology & Behavior',
      label: '🧠 Psychology & Behavior',
      legacyAliases: ['Psychology', 'Behavior', 'Cognitive Science'],
      hashtags: ['#Psychology', '#HumanBehavior', '#CognitiveScience', '#MentalModels', '#Mind']
    },
    {
      id: 'Health & Longevity',
      label: '❤️ Health & Longevity',
      legacyAliases: ['Health', 'Longevity', 'Medicine', 'Sleep'],
      hashtags: ['#Health', '#Longevity', '#SleepScience', '#Medicine', '#Wellbeing']
    },
    {
      id: 'AI & Technology',
      label: '🤖 AI & Technology',
      legacyAliases: ['AI', 'Technology', 'Machine Learning'],
      hashtags: ['#AI', '#Technology', '#MachineLearning', '#Computing', '#FutureTech']
    },
    {
      id: 'Physics & Energy',
      label: '⚡ Physics & Energy',
      legacyAliases: ['Physics', 'Energy', 'Thermodynamics'],
      hashtags: ['#Physics', '#Energy', '#Waves', '#Matter', '#Thermodynamics']
    },
    {
      id: 'Earth & Climate',
      label: '🌍 Earth & Climate',
      legacyAliases: ['Earth', 'Climate', 'Ecology', 'Environment'],
      hashtags: ['#Earth', '#Climate', '#Ecology', '#Environment', '#Sustainability']
    }
  ];

  window.SPICI_CATEGORIES = {
    spirituality: SPIRITUALITY_CATEGORIES,
    science: SCIENCE_CATEGORIES,
    getByRealm(realm) {
      return realm === 'science' ? SCIENCE_CATEGORIES : SPIRITUALITY_CATEGORIES;
    },
    getAll() {
      return [...SPIRITUALITY_CATEGORIES, ...SCIENCE_CATEGORIES];
    }
  };
})();
