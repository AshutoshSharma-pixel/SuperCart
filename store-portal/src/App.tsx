import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import Layout from './components/Layout.tsx'
import Login from './pages/Login.tsx'
import Dashboard from './pages/Dashboard.tsx'
import Transactions from './pages/Transactions.tsx'
import Products from './pages/Products.tsx'
import StockManagement from './pages/StockManagement.tsx'
import Discounts from './pages/Discounts.tsx'
import Subscription from './pages/Subscription.tsx'
import PaymentSettings from './pages/PaymentSettings.tsx'
import Guards from './pages/Guards.tsx'
import Suppliers from './pages/Suppliers.tsx'
import Purchases from './pages/Purchases.tsx'
import Families from './pages/Families.tsx'
import Reports from './pages/Reports.tsx'
import BusinessProfile from './pages/BusinessProfile.tsx'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />
}

// A store whose plan is locked can only reach the Subscription page to renew.
function ActiveStoreRoute({ children }: { children: React.ReactNode }) {
  const { store } = useAuth()
  return store?.isLocked ? <Navigate to="/subscription" replace /> : <>{children}</>
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<ActiveStoreRoute><Dashboard /></ActiveStoreRoute>} />
          <Route path="transactions" element={<ActiveStoreRoute><Transactions /></ActiveStoreRoute>} />
          <Route path="products" element={<ActiveStoreRoute><Products /></ActiveStoreRoute>} />
          <Route path="stock" element={<ActiveStoreRoute><StockManagement /></ActiveStoreRoute>} />
          <Route path="families" element={<ActiveStoreRoute><Families /></ActiveStoreRoute>} />
          <Route path="purchases" element={<ActiveStoreRoute><Purchases /></ActiveStoreRoute>} />
          <Route path="suppliers" element={<ActiveStoreRoute><Suppliers /></ActiveStoreRoute>} />
          <Route path="reports" element={<ActiveStoreRoute><Reports /></ActiveStoreRoute>} />
          <Route path="business" element={<ActiveStoreRoute><BusinessProfile /></ActiveStoreRoute>} />
          <Route path="discounts" element={<ActiveStoreRoute><Discounts /></ActiveStoreRoute>} />
          <Route path="subscription" element={<Subscription />} />
          <Route path="payment-settings" element={<ActiveStoreRoute><PaymentSettings /></ActiveStoreRoute>} />
          <Route path="guards" element={<ActiveStoreRoute><Guards /></ActiveStoreRoute>} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
