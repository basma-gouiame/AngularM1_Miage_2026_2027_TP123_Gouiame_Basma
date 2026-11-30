import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { HttpEventType } from '@angular/common/http';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioPageComponent } from './studio-page';
import { TrackService } from '../../shared/services/track.service';
import { FakeMediaRecorder, installFakeMedia } from '../../shared/testing/fake-media';
import { FakeStudioAudioContext, installFakeStudioAudio } from '../../shared/testing/fake-studio-audio';
import { STUDIO_AUDIO_MESSAGES } from '../../shared/services/studio-audio.service';
import { STUDIO_RECORDER_MESSAGES } from '../../shared/services/studio-recorder.service';
import { noteFrequency } from '../../shared/utils/music';
import { fretMidi } from '../../shared/utils/guitar';
import { STRING_VIBRATION_MS } from './studio-page';

describe('StudioPageComponent', () => {
  let fixture: ComponentFixture<StudioPageComponent>;
  let component: StudioPageComponent;
  let root: HTMLElement;
  let upload$: Subject<unknown>;
  let tracks: { upload: ReturnType<typeof vi.fn> };
  const ctx = () => FakeStudioAudioContext.instances[0];
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    await fixture.whenStable();
  };

  async function create() {
    fixture = TestBed.createComponent(StudioPageComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }
  const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector);

  beforeEach(() => {
    installFakeMedia(['audio/webm;codecs=opus']);
    installFakeStudioAudio();
    upload$ = new Subject();
    tracks = { upload: vi.fn(() => upload$) };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: TrackService, useValue: tracks }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('navigateur sans Web Audio : message français, pas de studio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    await create();
    expect(root.querySelector('.unsupported')?.textContent).toBe(STUDIO_AUDIO_MESSAGES.unsupported);
    expect(root.querySelector('.piano-keys')).toBeNull();
  });

  it('sans MediaRecorder : on peut jouer, l’enregistrement affiche un message', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    await create();
    expect(root.querySelector('.record-unsupported')?.textContent).toBe(STUDIO_RECORDER_MESSAGES.noMediaRecorder);
    expect(button('.start-rec')).toBeNull();
    expect(root.querySelectorAll('.key')).toHaveLength(25);
  });

  it('clavier d’ordinateur : touche physique → note ; répétition et champ de saisie ignorés', async () => {
    await create();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', key: 'q' }));
    expect(ctx().oscillators()[0].frequency.setValueAtTime).toHaveBeenCalledWith(noteFrequency(60), 0);
    const count = ctx().oscillators().length;

    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', repeat: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' })); // touche non attribuée
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));
    input.remove();
    expect(ctx().oscillators().length).toBe(count);

    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
    expect(component.pressed().has(60)).toBe(false);
  });

  it('séquenceur : grille 4 × 16, cases à cocher, tempo borné, note de basse', async () => {
    await create();
    const rows = [...root.querySelectorAll('.sequencer tr')];
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual(['Grosse caisse', 'Caisse claire', 'Charleston', 'Basse']);
    expect(rows[0].querySelectorAll('.cell')).toHaveLength(16);

    const cell = rows[1].querySelectorAll<HTMLButtonElement>('.cell')[2];
    expect(cell.getAttribute('aria-pressed')).toBe('false');
    cell.click();
    await fixture.whenStable();
    expect(cell.getAttribute('aria-pressed')).toBe('true');
    expect(component.pattern().snare[2]).toBe(true);

    const bpm = root.querySelector<HTMLInputElement>('input.bpm')!;
    bpm.value = '300';
    bpm.dispatchEvent(new Event('input'));
    expect(component.bpm()).toBe(180);

    const select = root.querySelector<HTMLSelectElement>('select.bass-note')!;
    select.value = '40';
    select.dispatchEvent(new Event('change'));
    expect(component.bassNote()).toBe(40);

    button('.clear')!.click();
    expect(Object.values(component.pattern()).every((row) => row.every((on) => !on))).toBe(true);
  });

  it('lecture en boucle puis arrêt', async () => {
    await create();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    button('.play-loop')!.click();
    expect(component.audio.playing()).toBe(true);
    expect(ctx().oscillators().length).toBeGreaterThan(0); // grosse caisse et basse du pas 0
    fixture.detectChanges();
    expect(button('.play-loop')?.textContent?.trim()).toBe('■ Arrêter');
    button('.play-loop')!.click();
    expect(component.audio.playing()).toBe(false);
  });

  it('Enregistrer → WAV : écouter, télécharger, ajouter à ma bibliothèque (privée, titre saisi)', async () => {
    await create();
    button('.start-rec')!.click();
    await fixture.whenStable();
    expect(FakeMediaRecorder.instances[0].stream).toBe(ctx().streamDestination.stream);
    expect(root.querySelector('.rec')).not.toBeNull();

    button('.stop-rec')!.click();
    await settle();
    expect(root.querySelector<HTMLAudioElement>('audio.preview')?.getAttribute('src')).toBe('blob:fake-recording');
    expect(root.querySelector('.meta')?.textContent).toContain('WAV');

    const title = root.querySelector<HTMLInputElement>('.title-input')!;
    title.value = 'Ma boucle';
    title.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(root.querySelector('a.download')?.getAttribute('download')).toBe('studio-ma-boucle.wav');

    button('.add')!.click();
    const [file, sentTitle, visibility] = tracks.upload.mock.calls[0] as [File, string, string];
    expect(file.type).toBe('audio/wav');
    expect(file.name).toBe('studio-ma-boucle.wav');
    expect(sentTitle).toBe('Ma boucle');
    expect(visibility).toBe('private');

    upload$.next({ type: HttpEventType.UploadProgress, loaded: 1, total: 4 });
    await fixture.whenStable();
    expect(button('.add')?.textContent?.trim()).toBe('Envoi… 25 %');
    upload$.next({ type: HttpEventType.Response, body: { id: 't9' } });
    await fixture.whenStable();
    expect(root.querySelector('.added')?.textContent).toContain('Ajoutée à votre bibliothèque');
    expect(button('.add')).toBeNull(); // pas de double envoi
  });

  it("erreur d'envoi : message du serveur ; Recommencer revient au bouton Enregistrer", async () => {
    await create();
    component.startRecording();
    component.stopRecording();
    await settle();
    component.addToLibrary();
    upload$.error({ status: 400, error: { message: 'Format audio non accepté' } });
    await fixture.whenStable();
    expect(root.querySelector('.upload-error')?.textContent).toBe('Format audio non accepté');

    button('.restart')!.click();
    await fixture.whenStable();
    expect(button('.start-rec')).not.toBeNull();
    expect(root.querySelector('audio.preview')).toBeNull();
  });

  it("quitter la page arrête le séquenceur et ferme l'AudioContext", async () => {
    await create();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    component.togglePlay();
    fixture.destroy();
    expect(ctx().close).toHaveBeenCalled();
  });
  // ------------------------------------------------------------ nouveau design : piano 2 octaves

  it('piano et guitare affichés ensemble, au-dessus du séquenceur ; plus de sélecteur d’instrument', async () => {
    await create();
    const cards = [...root.querySelectorAll('article.card')].map((c) => c.classList[1]);
    expect(cards.slice(0, 3)).toEqual(['instrument-card', 'instrument-card', 'sequencer-card']);
    expect(root.querySelector('.piano-card')).not.toBeNull();
    expect(root.querySelector('.guitar-card')).not.toBeNull();
    expect(root.querySelector('.instrument')).toBeNull();
  });

  it('piano : 2 octaves (15 blanches, 10 noires), nom de la note et lettre sur chaque touche', async () => {
    await create();
    expect(root.querySelectorAll('.key.white')).toHaveLength(15);
    expect(root.querySelectorAll('.key.black')).toHaveLength(10);
    const first = root.querySelector('.key.white')!;
    expect(first.querySelector('.key-note')?.textContent).toBe('Do4');
    expect(first.querySelector('.key-letter')?.textContent).toBe('Q');
    const doDiese = root.querySelector<HTMLElement>('.key.black')!;
    expect(doDiese.querySelector('.key-note')?.textContent).toBe('Do#4');
    expect(doDiese.style.getPropertyValue('--after')).toBe('0');
  });

  it('piano : appui → la note sonne et la touche s’enfonce ; glisser le doigt joue chaque touche survolée une fois', async () => {
    await create();
    const piano = root.querySelector<HTMLElement>('.piano')!;
    const key = (midi: number) => root.querySelector<HTMLElement>(`[data-midi="${midi}"]`)!;
    let under: Element = key(69);
    // jsdom ne calcule pas la mise en page : on indique quelle touche est sous le doigt.
    Object.defineProperty(document, 'elementFromPoint', { value: () => under, configurable: true });
    const playSpy = vi.spyOn(component.audio, 'playNote');

    piano.dispatchEvent(new MouseEvent('pointerdown', { clientX: 10, clientY: 10 }) as PointerEvent);
    await fixture.whenStable();
    expect(playSpy).toHaveBeenLastCalledWith(69, 'piano');
    expect(key(69).classList).toContain('pressed');

    piano.dispatchEvent(new MouseEvent('pointermove') as PointerEvent); // même touche : rien
    under = key(71);
    piano.dispatchEvent(new MouseEvent('pointermove') as PointerEvent);
    under = key(72);
    piano.dispatchEvent(new MouseEvent('pointermove') as PointerEvent);
    expect(playSpy.mock.calls.map(([midi]) => midi)).toEqual([69, 71, 72]);

    piano.dispatchEvent(new MouseEvent('pointerup') as PointerEvent);
    under = key(74);
    piano.dispatchEvent(new MouseEvent('pointermove') as PointerEvent); // doigt levé : rien
    expect(playSpy).toHaveBeenCalledTimes(3);
  });

  it('clavier d’ordinateur prolongé : L → ré5', async () => {
    await create();
    const playSpy = vi.spyOn(component.audio, 'playNote');
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }));
    expect(playSpy).toHaveBeenCalledWith(74, 'piano');
  });

  // ------------------------------------------------------------ nouveau design : guitare

  it('manche : 6 cordes (graves plus épaisses et filées), 12 frettes, repères 3-5-7-9-12, sillet', async () => {
    await create();
    const strings = [...root.querySelectorAll<HTMLElement>('.string')];
    expect(strings).toHaveLength(6);
    const heights = strings.map((s) => parseFloat(s.style.height));
    // Affichage en tablature : Mi aigu en haut (le plus fin), Mi grave en bas (le plus épais).
    heights.slice(1).forEach((h, i) => expect(h).toBeGreaterThan(heights[i]));
    expect(strings.map((s) => s.classList.contains('wound'))).toEqual([false, false, false, true, true, true]);
    expect(root.querySelectorAll('.fret-wire')).toHaveLength(12);
    expect(root.querySelectorAll('.marker')).toHaveLength(5);
    expect(root.querySelectorAll('.marker.double')).toHaveLength(1);
    expect(root.querySelector('.nut')).not.toBeNull();
    expect(root.querySelectorAll('.string-row')[0].querySelectorAll('.fret-cell')).toHaveLength(13);
  });

  it('clic sur une corde à une case : la bonne note sonne, la corde vibre puis s’arrête', async () => {
    await create();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const playSpy = vi.spyOn(component.audio, 'playNote');
    // 2ᵉ ligne affichée = corde de Si (index 4) ; case 3 → Ré4.
    const row = root.querySelectorAll('.string-row')[1];
    const cell = row.querySelectorAll<HTMLButtonElement>('.fret-cell')[3];
    expect(cell.getAttribute('aria-label')).toBe('Corde 2 (Si), case 3 : Ré4');
    cell.click();
    fixture.detectChanges();
    expect(playSpy).toHaveBeenCalledWith(fretMidi(4, 3), 'guitar');
    expect(row.querySelector('.string')?.classList).toContain('vibrating');
    expect(row.querySelector('.finger')).not.toBeNull();

    vi.advanceTimersByTime(STRING_VIBRATION_MS);
    fixture.detectChanges();
    expect(row.querySelector('.string')?.classList).not.toContain('vibrating');
  });

  it('accord Do : doigts placés sur le manche, 6ᵉ corde étouffée, gratté du grave à l’aigu', async () => {
    await create();
    const playSpy = vi.spyOn(component.audio, 'playNote');
    const doButton = [...root.querySelectorAll<HTMLButtonElement>('.chord')].find((b) => b.textContent === 'Do')!;
    doButton.click();
    await fixture.whenStable();

    expect(doButton.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.finger.chord-finger')).toHaveLength(3); // cases 3, 2, 1
    expect(root.querySelectorAll('.muted-mark')).toHaveLength(1);
    expect(root.querySelectorAll('.open-mark')).toHaveLength(2);
    // Do : La3 (case 3), Mi3, Sol3, Do4, Mi4 — avec des instants croissants.
    expect(playSpy.mock.calls.map(([midi]) => midi)).toEqual([48, 52, 55, 60, 64]);
    const times = playSpy.mock.calls.map(([, , time]) => time as number);
    times.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(times[i]));
    expect(root.querySelectorAll('.string.vibrating')).toHaveLength(5);

    playSpy.mockClear();
    root.querySelector<HTMLButtonElement>('.strum')!.click(); // « Gratter » rejoue l'accord
    expect(playSpy).toHaveBeenCalledTimes(5);
  });

  it('« Cordes à vide » : Gratter joue les 6 cordes à vide (Mi La Ré Sol Si Mi)', async () => {
    await create();
    const playSpy = vi.spyOn(component.audio, 'playNote');
    root.querySelector<HTMLButtonElement>('.strum')!.click();
    expect(playSpy.mock.calls.map(([midi]) => midi)).toEqual([40, 45, 50, 55, 59, 64]);
    expect(root.querySelector('.chord.open')?.getAttribute('aria-pressed')).toBe('true');
  });
  it("régression : les cases du séquenceur ne sont pas positionnées en absolu (bug du grand rectangle vert)", async () => {
    await create();
    const sequencerCells = [...root.querySelectorAll<HTMLElement>('.sequencer .cell')];
    expect(sequencerCells).toHaveLength(64);
    // Aucune case du manche ne réutilise la classe du séquenceur, et inversement.
    expect(root.querySelectorAll('.neck .cell')).toHaveLength(0);
    expect(root.querySelectorAll('.sequencer .fret-cell')).toHaveLength(0);
    for (const cell of sequencerCells) {
      expect(getComputedStyle(cell).position).not.toBe('absolute');
    }
    const fretCell = root.querySelector<HTMLElement>('.neck .fret-cell')!;
    expect(getComputedStyle(fretCell).position).toBe('absolute');
  });
});
