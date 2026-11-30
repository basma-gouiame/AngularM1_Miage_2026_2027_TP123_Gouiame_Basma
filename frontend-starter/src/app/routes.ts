import { Routes } from '@angular/router';
import { authGuard } from './shared/guards/auth.guard';
import { LoginPageComponent } from './components/login-page/login-page';
import { ProfilePageComponent } from './components/profile-page/profile-page';
import { RegisterPageComponent } from './components/register-page/register-page';
import { TracksPageComponent } from './components/tracks-page/tracks-page';
import { StudioTestPageComponent } from './components/studio-test-page/studio-test-page';
import { FriendsPageComponent } from './components/friends-page/friends-page';
import { PlaybackPageComponent } from './components/playback-page/playback-page';
import { StudioPageComponent } from './components/studio-page/studio-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'tracks' },
  { path: 'login', component: LoginPageComponent },
  { path: 'register', component: RegisterPageComponent },
  { path: 'profile', component: ProfilePageComponent, canActivate: [authGuard] },
  { path: 'tracks', component: TracksPageComponent, canActivate: [authGuard] },
  // Play-back : la lecture de la piste est vérifiée par le serveur (404 sinon).
  { path: 'tracks/:id/playback', component: PlaybackPageComponent, canActivate: [authGuard] },
  { path: 'studio-test', component: StudioTestPageComponent, canActivate: [authGuard] },
  { path: 'studio', component: StudioPageComponent, canActivate: [authGuard] },
  { path: 'friends', component: FriendsPageComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: 'tracks' },
];
