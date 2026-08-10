const ptBR = {
  common: {
    chatbot: 'Chatbot',
    send: 'Enviar',
    ask: 'Pergunte alguma coisa',
    themeToggle: 'Alternar tema',
  },
  sidebar: {
    dashboard: 'Dashboard',
    chat: 'Ambiente de testes',
    settings: 'Chatbot',
  },
  userChat: {
    greeting: 'Como posso ajudar?',
    greetingTenant: 'Como posso ajudar? Sou {bot}.',
    greetingTenantFemale: 'Como posso ajudar? Sou a {bot}.',
    greetingTenantMale: 'Como posso ajudar? Sou o {bot}.',
    loadError: 'Não foi possível carregar este assistente.',
    suggestSubtitle: 'Digite ? para ver perguntas frequentes ou escreva a sua.',
    suggestTitle: 'Perguntas frequentes',
    placeholder: 'Pergunte ou digite ? para ver perguntas frequentes',
    changeBot: 'Trocar assistente',
  },
  adminChat: {
    banner: 'Ambiente de testes',
    bannerHint: 'As mensagens não são registradas nas métricas de produção.',
    greeting: 'Teste o chatbot',
    subtitle:
      'Simule perguntas para validar as respostas antes de publicá-las.',
  },
  chat: {
    thinking: 'Digitando',
    error: 'Falha ao consultar o assistente. Tente novamente.',
    // UX por código devolvido pelo backend — o `message` cru do servidor nunca
    // é exibido. Ver `.claude/rules/error-handling.md`.
    errors: {
      retrieval_unavailable:
        'A busca de respostas está indisponível no momento. Tente novamente em instantes.',
      invalid_message: 'Mensagem inválida ou vazia.',
    },
    showDetail: 'Ver detalhes',
    hideDetail: 'Ocultar detalhes',
    commands: {
      title: 'Comandos',
      empty: 'Nenhum comando com esse nome.',
      placeholder: 'Pergunte ou digite / para ver os comandos',
      pending: {
        label: '/pendentes',
        description: 'Listar perguntas sem resposta e responder uma delas',
      },
      faqs: {
        label: '/respostas',
        description: 'Ver as perguntas já cadastradas e suas respostas',
      },
      suggest: {
        label: '/faq',
        description: 'Ver sugestões de perguntas prontas para simular no chat',
        title: 'Sugestões de perguntas',
        empty: 'Nenhuma FAQ cadastrada para sugerir ainda.',
        loading: 'Carregando sugestões...',
        loadError: 'Não foi possível carregar as sugestões.',
        picked: 'Escolha uma pergunta para simular:',
      },
    },
    faqs: {
      loading: 'Buscando as FAQs publicadas...',
      title: 'Perguntas cadastradas',
      count: '{count} FAQ(s) publicada(s).',
      empty: 'Nenhuma FAQ publicada ainda. Use /pendentes para começar.',
      loadError: 'Não foi possível carregar as FAQs.',
    },
    curator: {
      loading: 'Buscando perguntas sem resposta...',
      pendingTitle: 'Perguntas sem resposta',
      empty: 'Nenhuma pergunta pendente. A base cobre tudo por enquanto.',
      loadError: 'Não foi possível carregar as perguntas.',
      summary: '{count}x · última {date}',
      variants: 'Também perguntaram assim:',
      answer: 'Responder',
      answerNow: 'Responder agora',
      picked: 'Responder: {question}',
      askAnswer: 'Certo. O que devo responder para "{question}"?',
      confirmTitle: 'Confirma publicar esta resposta?',
      confirmAdjusted:
        'Ajustei assim: quando alguém perguntar "{question}", vou responder "{answer}". Publico? (responda com "sim" ou "não")',
      confirmRawFallback:
        'Não consegui ajustar o texto com a IA. Vou publicar exatamente como você escreveu: quando alguém perguntar "{question}", vou responder "{answer}". Publico assim? (responda com "sim" ou "não")',
      confirmVariations: 'Também vou reconhecer estas formas de perguntar:',
      rewrite: 'Reescreva a resposta e envie de novo.',
      confirmUnclear:
        'Não entendi. Responda com "sim" para publicar ou "não" para cancelar.',
      questionLabel: 'Pergunta',
      answerLabel: 'Resposta',
      confirm: 'Confirmar e publicar',
      cancel: 'Cancelar',
      cancelled: 'Ok, cancelei. Nada foi publicado.',
      polishing: 'Ajustando o texto...',
      publishing: 'Publicando e indexando...',
      published: 'Pronto. FAQ #{id} publicada e associada à pergunta.',
      resolved: '{count} pergunta(s) saíram da fila.',
      promoted: '{count} fraseado(s) real(is) viraram variações indexadas.',
      error: 'Falha ao publicar a resposta. Nada foi salvo.',
      rejected: {
        prefix: 'Não publiquei:',
        question_is_greeting:
          'A pergunta parece uma saudação, não uma dúvida real.',
        question_not_faq:
          'A pergunta parece uma gíria ou teste, não uma FAQ real.',
        answer_not_faq:
          'A resposta parece uma gíria ou teste, não conteúdo de FAQ.',
        emoji_only: 'Somente emojis não formam uma FAQ.',
        no_content:
          'Pergunta ou resposta sem palavras significativas. Reescreva com contexto.',
        llm_rejected:
          'A IA identificou que a entrada não forma uma FAQ válida.',
        llm_invalid_json:
          'A IA não devolveu um rascunho utilizável. Tente novamente.',
        answer_not_grounded:
          'A resposta gerada ficou vazia. Reescreva com mais detalhes.',
        answer_hallucinated:
          'A resposta gerada inventou ou perdeu informação. Detalhe melhor a resposta.',
      },
    },
  },
  settings: {
    title: 'Chatbot',
    subtitle: 'Defina a persona, o gênero e os idiomas do assistente.',
    identity: {
      title: 'Identidade',
      subtitle: 'Nome e gênero com que o bot se apresenta.',
    },
    name: {
      label: 'Nome do bot',
      placeholder: 'Ex.: Nina',
      hint: 'Aparece na saudação. Até 60 caracteres.',
    },
    gender: {
      title: 'Gênero',
      subtitle: 'Define a concordância nos textos escritos pelo bot.',
      neutral: {
        title: 'Neutro',
        description: 'Sem marcação: "assistente virtual de FAQ".',
      },
      female: {
        title: 'Feminino',
        description: 'Concorda no feminino: "a assistente de FAQ".',
      },
      male: {
        title: 'Masculino',
        description: 'Concorda no masculino: "o assistente de FAQ".',
      },
    },
    personality: {
      title: 'Personalidade',
      subtitle:
        'Tom dos textos que o bot escreve por conta própria — saudação, "não encontrei" e "não entendi".',
      friendly: {
        title: 'Amigável',
        description: 'Próximo e acolhedor, com linguagem informal.',
      },
      formal: {
        title: 'Formal',
        description: 'Cordial e impessoal, sem gírias.',
      },
      objective: {
        title: 'Objetivo',
        description: 'Direto ao ponto, sem preâmbulo.',
      },
      technical: {
        title: 'Técnico',
        description:
          'Preciso e detalhista; pede contexto para refinar a busca.',
      },
    },
    languages: {
      title: 'Idiomas',
      subtitle:
        'Idiomas que o bot fala. A busca acontece dentro do idioma da pergunta.',
      active: 'Ativo',
      locked: 'Único idioma disponível por enquanto.',
      'pt-BR': {
        label: 'Português (Brasil)',
        description: 'Idioma canônico da base de conhecimento.',
      },
    },
    preview: {
      title: 'Prévia',
      subtitle:
        'Como o bot fala com a configuração salva. Atualiza ao sincronizar.',
      greeting: 'Saudação',
      identity: 'Quando perguntam quem ele é',
      fallback: 'Sem resposta na base',
      junk: 'Não entendi',
    },
    scope:
      'A persona muda só os textos do próprio bot. Respostas de FAQ continuam sendo entregues exatamente como foram aprovadas.',
    sync: {
      label: 'Sincronizar configuração',
      syncing: 'Sincronizando configuração...',
      synced: 'Configuração sincronizada',
    },
    saved: 'Configuração sincronizada.',
    loadError: 'Não foi possível carregar a configuração do chatbot.',
    errors: {
      generic: 'Não foi possível salvar. Tente novamente.',
      name_required: 'Informe o nome do bot.',
      name_too_long: 'O nome do bot passa de 60 caracteres.',
      unknown_personality: 'Personalidade inválida.',
      unknown_gender: 'Gênero inválido.',
      languages_required: 'Selecione pelo menos um idioma.',
      unsupported_language: 'Idioma ainda não suportado pelo backend.',
    },
  },
  login: {
    title: 'Área administrativa',
    subtitle: 'Entre para acessar o painel do chatbot.',
    email: 'E-mail',
    emailPlaceholder: 'voce@empresa.com',
    password: 'Senha',
    submit: 'Entrar',
    submitting: 'Entrando...',
    logout: 'Sair',
    // Uma chave por code devolvido pelo backend. `generic` cobre code novo que
    // o frontend ainda não conhece — t() devolveria a própria chave crua.
    errors: {
      generic: 'Não foi possível entrar. Tente novamente.',
      invalid_credentials: 'E-mail ou senha inválidos.',
      rate_limited: 'Muitas tentativas. Aguarde alguns instantes.',
      network: 'Falha de conexão com o servidor.',
      session_expired: 'Sua sessão expirou. Entre novamente.',
    },
  },
  account: {
    menuLabel: 'Menu da conta',
    signedInAs: 'Conectado como {email}',
    tenantLabel: 'Empresa',
  },
  tenantPicker: {
    title: 'Escolha um assistente',
    subtitle:
      'Cada empresa tem seu próprio chatbot e sua própria base de respostas.',
    open: 'Abrir chat',
    empty: 'Nenhum assistente disponível no momento.',
    loading: 'Carregando assistentes',
    loadError: 'Não foi possível carregar a lista de assistentes.',
    retry: 'Tentar novamente',
    notFound: {
      title: 'Assistente não encontrado',
      description: 'O endereço {slug} não corresponde a nenhum assistente.',
      back: 'Ver assistentes disponíveis',
    },
  },
  dashboard: {
    metrics: {
      total: 'Consultas totais',
      totalHint: 'Todas as interações registradas',
      responseRate: 'Taxa de resposta',
      responseRateHint: 'Perguntas com resposta cadastrada',
      unanswered: 'Sem resposta',
      unansweredHint: 'Precisam de cadastro',
      categories: 'Categorias ativas',
      categoriesHint: 'Distribuídas nas consultas',
    },
    topQuestions: {
      title: 'Perguntas mais frequentes',
      subtitle: 'Ranking das perguntas com maior volume',
    },
    unanswered: {
      title: 'Perguntas sem resposta cadastrada',
      subtitle: 'Priorize o cadastro dessas perguntas para reduzir lacunas',
    },
    byCategory: {
      title: 'Distribuição por categoria',
      subtitle: 'Volume de consultas agrupadas por categoria da FAQ',
      other: 'Outros',
    },
    timeseries: {
      title: 'Evolução temporal',
      subtitle: 'Consultas dos últimos 30 dias',
      total: 'Total',
      answered: 'Respondidas',
    },
    empty: 'Nenhum dado disponível ainda.',
    error: 'Não foi possível carregar os dados.',
  },
} as const;

export default ptBR;
