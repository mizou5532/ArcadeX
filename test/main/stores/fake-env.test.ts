import { describe, expect, it } from 'vitest';
import { fakeEnv } from './fake-env';

describe('faux PC des tests de connecteurs', () => {
  it('Windows : insensible à la casse et aux « / », dossiers parents implicites', async () => {
    const env = fakeEnv({ files: { 'D:\\XboxGames\\Forza\\Content\\appxmanifest.xml': '<x/>', 'D:\\.GamingRoot': Buffer.from([1]) }, dirs: ['C:\\Vide'] });
    expect(await env.readText('d:/xboxgames/forza/content/APPXMANIFEST.xml')).toBe('<x/>');
    expect((await env.list('D:\\'))?.sort()).toEqual(['.GamingRoot', 'XboxGames']);
    expect(await env.list('D:\\XboxGames\\')).toEqual(['Forza']);
    expect(await env.exists('D:\\XboxGames\\Forza')).toBe(true);
    expect(await env.list('C:\\Vide')).toEqual([]);
    expect(await env.list('C:\\Absent')).toBeNull();
    expect(await env.readBytes('D:\\.GamingRoot')).toEqual(Buffer.from([1]));
  });

  it('Mac : chemins exacts depuis la racine', async () => {
    const env = fakeEnv({ platform: 'darwin', files: { '/Users/Shared/Riot Games/Metadata/a.yaml': 'x: 1' } });
    expect(await env.list('/Users/Shared/Riot Games')).toEqual(['Metadata']);
    expect(await env.list('/')).toEqual(['Users']);
    expect(await env.readText('/users/shared/Riot Games/Metadata/a.yaml')).toBeNull();
  });
});
