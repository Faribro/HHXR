import AdminFleetDashboard from '@/components/AdminFleetDashboard';

export const metadata = {
    title: 'HHXR MDM | Fleet Command',
    description: 'Centralized command and control dashboard for the HHXR device fleet.',
};

export default function AdminPage() {
    return <AdminFleetDashboard />;
}
