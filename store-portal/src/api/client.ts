import axios from 'axios'

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'https://supercart-backend-77807676789.asia-south1.run.app/api',
})

api.interceptors.request.use((config) => {
    const token = localStorage.getItem('store_token')
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
})

api.interceptors.response.use(
    (res) => res,
    (err) => {
        if (err.response?.status === 401) {
            localStorage.removeItem('store_token')
            localStorage.removeItem('store_info')
            window.location.href = '/login'
        }
        // The backend locks a store whose plan ran out: send the owner to renew.
        if (err.response?.status === 403 && /locked/i.test(err.response?.data?.error || '')) {
            try {
                const info = JSON.parse(localStorage.getItem('store_info') || 'null')
                if (info && !info.isLocked) {
                    localStorage.setItem('store_info', JSON.stringify({ ...info, isLocked: true }))
                }
            } catch { /* ignore */ }
            if (window.location.pathname !== '/subscription') window.location.href = '/subscription'
        }
        return Promise.reject(err)
    }
)

export default api
