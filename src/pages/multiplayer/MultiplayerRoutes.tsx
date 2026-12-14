// The multiplayer section's routes, loaded lazily from App.tsx so the analysis site's bundle is unaffected.
import { Route, Routes } from 'react-router-dom';
import NotFound from '../NotFound';
import CreateRoom from './CreateRoom';
import JoinRoom from './JoinRoom';
import Lobby from './Lobby';
import MultiplayerHome from './MultiplayerHome';
import MultiplayerLayout from './MultiplayerLayout';
import { MultiplayerServicesProvider, type MultiplayerServices } from './services';

export default function MultiplayerRoutes({ services }: { services?: MultiplayerServices }) {
  return (
    <MultiplayerServicesProvider value={services}>
      <Routes>
        <Route element={<MultiplayerLayout />}>
          <Route index element={<MultiplayerHome />} />
          <Route path="create" element={<CreateRoom />} />
          <Route path="join" element={<JoinRoom />} />
          <Route path="join/:roomId" element={<JoinRoom />} />
          <Route path="room/:roomId" element={<Lobby />} />
          <Route path="*" element={<NotFound what="This multiplayer page" />} />
        </Route>
      </Routes>
    </MultiplayerServicesProvider>
  );
}
