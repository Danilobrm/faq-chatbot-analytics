import { describe, expect, it } from 'vitest';

import {
  CHAT_COMMANDS,
  buildQuestionCommands,
  isCommandInput,
  matchCommands,
  resolveCommand,
} from './chatCommands.ts';

describe('isCommandInput', () => {
  it('detects a slash at the start', () => {
    expect(isCommandInput('/pend')).toBe(true);
    expect(isCommandInput('   /pend')).toBe(true);
  });

  it('ignores a slash anywhere else', () => {
    expect(isCommandInput('e/ou')).toBe(false);
    expect(isCommandInput('qual o prazo?')).toBe(false);
  });
});

describe('matchCommands', () => {
  it('lists every command for a bare slash', () => {
    expect(matchCommands('/')).toEqual([...CHAT_COMMANDS]);
  });

  it('filters by prefix, case-insensitively', () => {
    expect(matchCommands('/PEND').map((c) => c.id)).toEqual(['pending']);
    expect(matchCommands('/resp').map((c) => c.id)).toEqual(['faqs']);
  });

  it('exposes every curator command', () => {
    expect(matchCommands('/').map((c) => c.id)).toEqual([
      'pending',
      'faqs',
      'suggest',
    ]);
  });

  it('returns nothing for a non-command', () => {
    expect(matchCommands('pendentes')).toEqual([]);
  });

  it('returns nothing when no trigger matches', () => {
    expect(matchCommands('/zzz')).toEqual([]);
  });
});

describe('buildQuestionCommands', () => {
  const faqs = [
    { id: 1, question: 'Como rastrear meu pedido?' },
    { id: 2, question: 'Quais formas de pagamento são aceitas?' },
  ];

  it('sends the question itself, not the trigger', () => {
    const [first] = buildQuestionCommands(faqs);

    expect(first?.submit).toBe('Como rastrear meu pedido?');
    expect(first?.label).toBe('Como rastrear meu pedido?');
    expect(first?.trigger.startsWith('/')).toBe(true);
  });

  it('drops blanks and repeated questions', () => {
    const commands = buildQuestionCommands([
      { id: 1, question: 'Aceitam Pix?' },
      { id: 2, question: '  aceitam pix?  ' },
      { id: 3, question: '   ' },
    ]);

    expect(commands).toHaveLength(1);
  });

  it('caps the list', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: i,
      question: `Pergunta ${i}?`,
    }));

    expect(buildQuestionCommands(many, 5)).toHaveLength(5);
  });

  it('matches by content, accent-insensitively', () => {
    const commands = buildQuestionCommands(faqs);

    expect(matchCommands('/', commands)).toHaveLength(2);
    expect(matchCommands('/pagamento', commands).map((c) => c.id)).toEqual([
      'faq-2',
    ]);
    expect(matchCommands('/sao aceitas', commands).map((c) => c.id)).toEqual([
      'faq-2',
    ]);
    expect(matchCommands('/entrega', commands)).toEqual([]);
  });

  it('keeps curator commands on prefix matching only', () => {
    // "/s" não pode listar /pendentes só porque a palavra contém um "s".
    expect(matchCommands('/s')).toEqual([]);
  });
});

describe('resolveCommand', () => {
  it('resolves only an exact trigger', () => {
    expect(resolveCommand('/pendentes')?.id).toBe('pending');
    expect(resolveCommand('  /Pendentes  ')?.id).toBe('pending');
    expect(resolveCommand('/respostas')?.id).toBe('faqs');
  });

  it('does not resolve a partial trigger', () => {
    expect(resolveCommand('/pend')).toBeNull();
  });

  it('does not resolve plain text', () => {
    expect(resolveCommand('quais formas de pagamento?')).toBeNull();
  });
});
