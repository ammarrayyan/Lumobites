'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, Plus, Search, Filter, Trash2, CheckCircle2, Edit3, ArrowLeft, PawPrint, Calendar, ShieldCheck, Mail, MessageSquare, Camera, Upload, X, Image as ImageIcon, RefreshCw, Power, BarChart3, Star, Loader2 } from 'lucide-react';
import PetPhotoCarousel from '@/components/PetPhotoCarousel';
import CityAutocompleteInput from '@/components/CityAutocompleteInput';
import ChatModal from '@/components/ChatModal';
import PartnerBillingBanner from '@/components/PartnerBillingBanner';
import PartnerHoursEditor from '@/components/PartnerHoursEditor';
import ShelterEventsCard from '@/components/ShelterEventsCard';
import { extractPartnerMeta, formatPartnerHoursSummary } from '@/lib/partnerProfileHelper';
import { extractAdoptionMeta } from '@/lib/adoptionMetaHelper';
import { formatFullAddress } from '@/lib/formatCity';
import { getSessionAuthHeaders } from '@/lib/authHelper';

interface ShelterPet {
  id: string;
  name: string;
  species: string;
  breed: string;
  age: string;
  size: string;
  sex: string;
  spayed_neutered: boolean;
  temperament?: string;
  description?: string;
  adoption_fee?: string;
  adoption_process?: string;
  photo_urls: string[];
  status: 'available' | 'pending' | 'adopted';
  city: string;
  created_at: string;
  success_story?: string;
}

function ShelterDashboardContent() {
  const router = useRouter();
  const [shelterEmail, setShelterEmail] = useState('');
  const [shelterInfo, setShelterInfo] = useState<any>(null);
  const [monthlyPrice, setMonthlyPrice] = useState<number>(30);
  const [pets, setPets] = useState<ShelterPet[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Controls
  const [activeTab, setActiveTab] = useState<'overview' | 'available' | 'pending' | 'adopted' | 'inquiries' | 'applications' | 'profile' | 'reviews' | 'all'>('overview');
  const [applications, setApplications] = useState<any[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [storyPet, setStoryPet] = useState<ShelterPet | null>(null);
  const [storyText, setStoryText] = useState('');
  const [storySaving, setStorySaving] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState<any>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState('');
  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [inquiries, setInquiries] = useState<any[]>([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [activeChatInquiry, setActiveChatInquiry] = useState<any>(null);
  const [inquiryFilter, setInquiryFilter] = useState<'all' | 'unread' | 'replied' | 'archived'>('all');
  const [cancelingSubscription, setCancelingSubscription] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleToggleArchiveThread = async (petId: string, adopterEmail: string, currentArchived: boolean) => {
    if (!currentArchived) {
      if (!confirm('Archive this adopter conversation? It will be moved to the Archived tab.')) return;
    }
    try {
      const res = await fetch('/api/adoption/messages', {
        method: 'PATCH',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pet_id: petId, adopter_email: adopterEmail, archived: !currentArchived })
      });
      if (res.ok) {
        setInquiries(prev => prev.map(m => (m.pet_id === petId && (m.sender_email?.toLowerCase() === adopterEmail.toLowerCase() || m.receiver_email?.toLowerCase() === adopterEmail.toLowerCase())) ? { ...m, archived: !currentArchived } : m));
      }
    } catch (err) {
      console.error('Failed to toggle thread archive status:', err);
    }
  };
  const [search, setSearch] = useState('');
  const [speciesFilter, setSpeciesFilter] = useState('all');
  const [ageFilter, setAgeFilter] = useState('all');
  const [sizeFilter, setSizeFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'alpha'>('newest');

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Post / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPet, setEditingPet] = useState<ShelterPet | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    species: 'dog',
    breed: '',
    age: 'adult',
    size: 'medium',
    sex: 'male',
    spayed_neutered: true,
    temperament: '',
    description: '',
    adoption_fee: '',
    adoption_process: '',
    photo_urls: [''],
    city: ''
  });

  // Re-application Modal State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [isReapplyOpen, setIsReapplyOpen] = useState(false);
  const [reapplyFormData, setReapplyFormData] = useState({
    org_name: '',
    tax_id: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    website: '',
    org_photo_url: ''
  });
  const [reapplySubmitting, setReapplySubmitting] = useState(false);

  const handleReapplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReapplySubmitting(true);
    try {
      const res = await fetch('/api/adoption/shelter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reapplyFormData)
      });
      if (res.ok) {
        const data = await res.json();
        setShelterInfo(data.shelter);
        setIsReapplyOpen(false);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(`Re-submission failed: ${err.error || 'Check details'}`);
      }
    } catch {
      alert('Network error while re-submitting.');
    } finally {
      setReapplySubmitting(false);
    }
  };

  const handleSwitchAccount = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('lumo_pro_email');
      localStorage.removeItem('lumo_sitter_email');
      localStorage.removeItem('lumo_shelter_email');
      localStorage.removeItem('lumo_sitter_id');
      localStorage.removeItem('lumo_admin_bypass');
      document.cookie = 'lumo_pro_email=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      window.dispatchEvent(new Event('lumo-pro-update'));
      router.push('/account');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const email = (
      localStorage.getItem('lumo_shelter_email') ||
      localStorage.getItem('lumo_pro_email') ||
      localStorage.getItem('lumo_sitter_email') ||
      ''
    ).trim();

    const params = new URLSearchParams(window.location.search);
    const targetInquiryId = params.get('inquiry');
    const targetAdopter = params.get('adopter');

    if (!email) {
      if (targetInquiryId) {
        router.push(`/adoption/messages/${targetInquiryId}${targetAdopter ? `?adopter=${encodeURIComponent(targetAdopter)}` : ''}`);
      } else {
        router.replace('/adoption/shelter');
      }
      return;
    }

    setShelterEmail(email);
    fetchShelterDetails(email);

    if (targetInquiryId && email) {
      fetch(`/api/adoption/messages?pet_id=${targetInquiryId}&shelter_email=${encodeURIComponent(email)}`, {
        headers: getSessionAuthHeaders(),
      })
        .then(r => r.json())
        .then(data => {
          const msgs = data.messages || [];
          const match = msgs.find((m: any) => m.pet_id === targetInquiryId && (!targetAdopter || m.sender_email?.toLowerCase() === targetAdopter.toLowerCase() || m.receiver_email?.toLowerCase() === targetAdopter.toLowerCase()));
          if (match) {
            setActiveChatInquiry(match);
            setChatOpen(true);
          }
        })
        .catch(() => {});
    }
  }, []);

  const fetchShelterDetails = async (email: string) => {
    setLoading(true);
    try {
      // Fetch live pricing setting
      fetch('/api/partner-pricing?type=shelter')
        .then(r => r.json())
        .then(d => { if (d?.pricing?.monthly_price_usd) setMonthlyPrice(Number(d.pricing.monthly_price_usd)); })
        .catch(() => {});

      const res = await fetch(`/api/adoption/shelter?email=${encodeURIComponent(email)}&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: getSessionAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.shelter) {
          const meta = extractPartnerMeta(data.shelter);
          const enrichedShelter = {
            ...data.shelter,
            description: meta.cleanDescription,
            hours: meta.hours || {},
            gallery_urls: meta.gallery || [],
            starting_rate: meta.pricing.startingRate,
            pricing_type: meta.pricing.pricingType,
            pricing_note: meta.pricing.pricingNote,
            avg_rating: meta.avgRating,
            review_count: meta.reviewCount,
          };
          setShelterInfo(enrichedShelter);
          setProfileForm(enrichedShelter);
          if (data.shelter.id) {
            fetchShelterPets(data.shelter.id);
            fetchShelterInquiries(data.shelter.id, data.shelter.email);
            fetchShelterReviews(data.shelter.id);
            fetchApplications(data.shelter.id);
            try {
              if (new URLSearchParams(window.location.search).get('tab') === 'applications') setActiveTab('applications');
            } catch {}
          }
        } else {
          const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const targetInquiryId = params?.get('inquiry');
          const targetAdopter = params?.get('adopter');
          if (targetInquiryId) {
            router.push(`/adoption/messages/${targetInquiryId}${targetAdopter ? `?adopter=${encodeURIComponent(targetAdopter)}` : ''}`);
          } else {
            router.replace('/adoption/shelter');
          }
        }
      } else {
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const targetInquiryId = params?.get('inquiry');
        const targetAdopter = params?.get('adopter');
        if (targetInquiryId) {
          router.push(`/adoption/messages/${targetInquiryId}${targetAdopter ? `?adopter=${encodeURIComponent(targetAdopter)}` : ''}`);
        } else {
          router.replace('/adoption/shelter');
        }
      }
    } catch {
      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const targetInquiryId = params?.get('inquiry');
      const targetAdopter = params?.get('adopter');
      if (targetInquiryId) {
        router.push(`/adoption/messages/${targetInquiryId}${targetAdopter ? `?adopter=${encodeURIComponent(targetAdopter)}` : ''}`);
      } else {
        router.replace('/adoption/shelter');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchShelterReviews = async (shelterId: string) => {
    setLoadingReviews(true);
    try {
      const res = await fetch(`/api/adoption/shelter-reviews?shelter_id=${shelterId}`);
      if (res.ok) {
        const data = await res.json();
        setReviewsList(data.reviews || []);
      }
    } catch (e) {
      console.error('Failed to load shelter reviews:', e);
    } finally {
      setLoadingReviews(false);
    }
  };

  const fetchApplications = async (shelterId: string) => {
    setApplicationsLoading(true);
    try {
      const res = await fetch(`/api/adoption/applications?shelter_id=${encodeURIComponent(shelterId)}`, {
        headers: getSessionAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      setApplications(Array.isArray(data.applications) ? data.applications : []);
    } catch {
      setApplications([]);
    } finally {
      setApplicationsLoading(false);
    }
  };

  const updateApplicationStatus = async (id: string, status: string) => {
    setApplications(prev => prev.map(a => (a.id === id ? { ...a, status } : a)));
    try {
      await fetch('/api/adoption/applications', {
        method: 'PATCH',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ id, status }),
      });
    } catch {}
  };

  const saveStory = async () => {
    if (!storyPet) return;
    setStorySaving(true);
    try {
      const res = await fetch('/api/adoption/pets', {
        method: 'PATCH',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ id: storyPet.id, success_story: storyText }),
      });
      if (res.ok) {
        setPets(prev => prev.map(p => (p.id === storyPet.id ? { ...p, success_story: storyText.trim() } : p)));
        setStoryPet(null);
      } else {
        const d = await res.json().catch(() => ({}));
        alert(d.error || 'Could not save the happy ending. Please try again.');
      }
    } catch {
      alert('Could not save the happy ending. Please try again.');
    } finally {
      setStorySaving(false);
    }
  };

  const fetchShelterInquiries = async (shelterId: string, email: string) => {
    setInquiriesLoading(true);
    try {
      const res = await fetch(`/api/adoption/messages?shelter_id=${shelterId}&shelter_email=${encodeURIComponent(email)}`, {
        headers: getSessionAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        const msgs = data.messages || [];
        setInquiries(msgs);

        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const targetInquiryId = params.get('inquiry');
          const targetAdopter = params.get('adopter');
          if (targetInquiryId) {
            const match = msgs.find((m: any) => m.pet_id === targetInquiryId && (!targetAdopter || m.sender_email?.toLowerCase() === targetAdopter.toLowerCase() || m.receiver_email?.toLowerCase() === targetAdopter.toLowerCase()));
            if (match) {
              setActiveChatInquiry(match);
              setChatOpen(true);
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to fetch shelter inquiries:', err);
    } finally {
      setInquiriesLoading(false);
    }
  };

  const refreshDashboard = async () => {
    if (!shelterEmail) return;
    setIsRefreshing(true);
    try {
      await fetchShelterDetails(shelterEmail);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!shelterInfo) return;
    setSavingProfile(true);
    setProfileSaveError('');
    try {
      const res = await fetch('/api/adoption/shelter', {
        method: 'PATCH',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: shelterInfo.id,
          email: shelterInfo.email,
          org_name: profileForm.org_name,
          tax_id: profileForm.tax_id,
          phone: profileForm.phone,
          website: profileForm.website,
          org_photo_url: profileForm.org_photo_url,
          city: profileForm.city,
          address: profileForm.address,
          state: profileForm.state,
          zip: profileForm.zip,
          hours: profileForm.hours,
          gallery_urls: profileForm.gallery_urls,
          pricing: {
            pricingType: profileForm.pricing_type,
            startingRate: profileForm.starting_rate,
            pricingNote: profileForm.pricing_note,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update shelter profile');
      const meta = extractPartnerMeta(data.shelter);
      const enriched = {
        ...data.shelter,
        description: meta.cleanDescription,
        hours: meta.hours || {},
        gallery_urls: meta.gallery || [],
        starting_rate: meta.pricing.startingRate,
        pricing_type: meta.pricing.pricingType,
        pricing_note: meta.pricing.pricingNote,
        avg_rating: meta.avgRating,
        review_count: meta.reviewCount,
      };
      setShelterInfo(enriched);
      setProfileForm(enriched);
      setIsEditingProfile(false);
    } catch (err: any) {
      setProfileSaveError(err.message || 'Error updating profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const fetchShelterPets = async (shelterId: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/adoption/pets?shelter_id=${shelterId}`, {
        headers: getSessionAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setPets(data.pets || []);
      }
    } catch (err) {
      console.error('Failed to fetch shelter pets:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenAddModal = () => {
    setEditingPet(null);
    setFormData({
      name: '',
      species: 'dog',
      breed: '',
      age: 'adult',
      size: 'medium',
      sex: 'male',
      spayed_neutered: true,
      temperament: '',
      description: '',
      adoption_fee: '',
      adoption_process: '',
      photo_urls: [''],
      city: shelterInfo?.city || ''
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (pet: ShelterPet) => {
    setEditingPet(pet);
    const meta = extractAdoptionMeta(pet);
    setFormData({
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
      age: pet.age,
      size: pet.size,
      sex: pet.sex,
      spayed_neutered: pet.spayed_neutered !== undefined ? pet.spayed_neutered : true,
      temperament: pet.temperament || '',
      description: meta.cleanDescription || '',
      adoption_fee: pet.adoption_fee || '',
      adoption_process: pet.adoption_process || '',
      photo_urls: pet.photo_urls.length > 0 ? pet.photo_urls : [''],
      city: pet.city
    });
    setIsModalOpen(true);
  };

  const handlePhotoFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    files.forEach(file => {
      if (file.size > 10 * 1024 * 1024) {
        alert('File size must be under 10MB');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const MAX_WIDTH = 1200;
          const MAX_HEIGHT = 1200;
          if (width > height) {
            if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
          } else {
            if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          const base64 = canvas.toDataURL('image/jpeg', 0.8);
          setFormData(prev => ({
            ...prev,
            photo_urls: [...prev.photo_urls.filter(u => u.trim() !== ''), base64]
          }));
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemovePhoto = (index: number) => {
    setFormData(prev => ({
      ...prev,
      photo_urls: prev.photo_urls.filter((_, i) => i !== index)
    }));
  };

  const handleSavePet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shelterInfo?.id) {
      alert('Shelter verification required before posting.');
      return;
    }

    const validPhotos = formData.photo_urls.filter(u => u.trim() !== '');
    if (validPhotos.length === 0) {
      alert('At least one pet photo is required before posting an adoption listing.');
      return;
    }

    try {
      const payload = {
        ...formData,
        shelter_id: shelterInfo.id,
        photo_urls: validPhotos
      };

      const url = '/api/adoption/pets';
      const method = editingPet ? 'PATCH' : 'POST';
      const body = editingPet ? { id: editingPet.id, ...payload } : payload;

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        setIsModalOpen(false);
        fetchShelterPets(shelterInfo.id);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(`Failed to save: ${err.error || 'Check fields'}`);
      }
    } catch {
      alert('An error occurred while saving.');
    }
  };

  const handleStatusChange = async (petId: string, status: 'available' | 'pending' | 'adopted') => {
    const targetPet = pets.find(p => p.id === petId);
    const petName = targetPet?.name || 'this pet';

    if (status === 'adopted') {
      if (!confirm(`Mark ${petName} as adopted? This will update the pet's listing and invite anyone who inquired about ${petName} to share their review.`)) {
        return;
      }
    }

    try {
      const res = await fetch('/api/adoption/pets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: petId,
          status,
          shelter_id: shelterInfo?.id,
        })
      });

      if (res.ok) {
        setPets(prev => prev.map(p => p.id === petId ? { ...p, status } : p));
        setInquiries(prev => prev.map(m => m.pet_id === petId ? { ...m, adoption_pets: { ...(m.adoption_pets || {}), status } } : m));
        if (status === 'adopted') {
          alert(`🎉 ${petName} is now marked as adopted! Review invitations have been sent to inquirers.`);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Status update failed.');
      }
    } catch {
      alert('Network error updating status.');
    }
  };

  const handleDirectMarkAdopted = async (petId: string) => {
    await handleStatusChange(petId, 'adopted');
  };

  const handleDeletePet = async (petId: string) => {
    if (!confirm('Are you sure you want to delete this pet listing?')) return;
    try {
      const res = await fetch(`/api/adoption/pets?id=${petId}`, { method: 'DELETE' });
      if (res.ok) {
        setPets(prev => prev.filter(p => p.id !== petId));
      }
    } catch {
      alert('Delete failed');
    }
  };

  // Bulk operations
  const handleBulkAction = async (action: 'available' | 'pending' | 'adopted' | 'delete') => {
    if (selectedIds.length === 0) return;
    if (action === 'delete' && !confirm(`Delete ${selectedIds.length} selected listings?`)) return;

    try {
      const res = await fetch('/api/adoption/pets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: selectedIds,
          action: action === 'delete' ? 'delete' : undefined,
          status: action !== 'delete' ? action : undefined
        })
      });
      if (res.ok) {
        setSelectedIds([]);
        if (shelterInfo?.id) fetchShelterPets(shelterInfo.id);
      }
    } catch {
      alert('Bulk action failed');
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredPets.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredPets.map(p => p.id));
    }
  };

  const toggleSelectPet = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  // Filtering & Sorting
  let filteredPets = pets.filter(p => {
    const matchesTab = activeTab === 'all' || p.status === activeTab;
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) || p.breed.toLowerCase().includes(search.toLowerCase());
    const matchesSpecies = speciesFilter === 'all' || p.species.toLowerCase() === speciesFilter.toLowerCase();
    const matchesAge = ageFilter === 'all' || p.age.toLowerCase() === ageFilter.toLowerCase();
    const matchesSize = sizeFilter === 'all' || p.size.toLowerCase() === sizeFilter.toLowerCase();
    return matchesTab && matchesSearch && matchesSpecies && matchesAge && matchesSize;
  });

  if (sortBy === 'oldest') {
    filteredPets.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  } else if (sortBy === 'alpha') {
    filteredPets.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    filteredPets.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  const getDaysAgo = (iso: string) => {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
    return days === 0 ? 'Today' : `${days} d ago`;
  };

  // Org photo edit state
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [editPhotoUrl, setEditPhotoUrl] = useState('');

  // Logo upload (no more pasting links): JPG/PNG/WebP, max 2 MB. The server checks type and size again and stores the file.
  const readLogoFile = (file: File | undefined | null): Promise<string | null> =>
    new Promise((resolve) => {
      if (!file) return resolve(null);
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        alert('Logo must be a JPG, PNG or WebP image.');
        return resolve(null);
      }
      if (file.size > 2 * 1024 * 1024) {
        alert('Logo is too large. Please choose an image under 2 MB.');
        return resolve(null);
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });

  const handleSaveOrgPhoto = async () => {
    if (!shelterInfo?.id) return;
    try {
      const res = await fetch('/api/adoption/shelter', {
        method: 'PATCH',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id: shelterInfo.id, org_photo_url: editPhotoUrl })
      });
      if (res.ok) {
        const data = await res.json();
        setShelterInfo(data.shelter);
        setShowPhotoModal(false);
      }
    } catch {
      alert('Failed to update organization photo.');
    }
  };

  const handleDeleteShelterAccount = async () => {
    if (!shelterInfo || !shelterEmail) return;
    setDeletingAccount(true);
    try {
      const res = await fetch(`/api/adoption/shelter?email=${encodeURIComponent(shelterEmail)}`, {
        method: 'DELETE',
        headers: getSessionAuthHeaders(),
      });
      if (res.ok) {
        localStorage.removeItem('lumo_shelter_email');
        localStorage.removeItem('lumo_pro_email');
        localStorage.removeItem('lumo_sitter_email');
        localStorage.removeItem('lumo_sitter_id');
        window.dispatchEvent(new Event('lumo-pro-update'));
        alert('Your shelter account and all associated pets have been deleted.');
        router.push('/adoption');
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Failed to delete shelter account.');
      }
    } catch {
      alert('Error deleting shelter account.');
    } finally {
      setDeletingAccount(false);
      setShowDeleteModal(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!shelterInfo) return;
    let endDate = 'the end of your current billing period';
    if (shelterInfo.current_period_end) {
      try {
        const t = new Date(shelterInfo.current_period_end).getTime();
        if (!isNaN(t) && t > 0) endDate = new Date(t).toLocaleDateString();
      } catch {}
    }
    if (!window.confirm(`Are you sure you want to cancel your subscription?\n\nYour listing will remain active until ${endDate}, then it will not renew.`)) return;
    setCancelingSubscription(true);
    try {
      const res = await fetch('/api/stripe/cancel-partner-subscription', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ partner_id: shelterInfo.id, partner_type: 'shelter' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel subscription.');
      await fetchShelterDetails(shelterInfo.email);
    } catch (err: any) {
      console.error('Cancel subscription error:', err);
    } finally {
      setCancelingSubscription(false);
    }
  };

  return (
    <div data-testid="shelter-dashboard-root" className="lumo-dash min-h-screen bg-[#F7F3EE] text-[#191919] p-4 md:p-8 font-inter">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div 
          style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
          className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl border border-[#DFD3C7] shadow-xs"
        >
          <div className="flex items-center gap-4">
            {shelterInfo?.org_photo_url ? (
              <div className="w-14 h-14 rounded-2xl overflow-hidden border border-[#DFD3C7] shrink-0 flex items-center justify-center bg-white shadow-2xs">
                <img src={shelterInfo.org_photo_url} alt={shelterInfo.org_name} className="w-full h-full object-cover" />
              </div>
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-white border border-[#DFD3C7] flex items-center justify-center text-[#8B5E3C] shrink-0 font-bold shadow-2xs">
                <Building2 className="w-7 h-7" />
              </div>
            )}
            <div>
              <h1 className="text-xl font-black text-[#2E2419] flex items-center gap-2">
                {shelterInfo?.org_name || 'Shelter Management Dashboard'}
              </h1>
              <div className="flex items-center gap-2 text-xs text-[#8B7E7D] mt-0.5">
                <span>{shelterInfo?.status ? `Status: ${String(shelterInfo.status).toUpperCase()}` : 'Rescue Partner Portal'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {shelterInfo?.status?.toLowerCase() === 'approved' && (() => {
              const isExpired = shelterInfo.subscription_status !== 'active' && (shelterInfo.subscription_status === 'canceled' || (shelterInfo.trial_end && new Date(shelterInfo.trial_end) < new Date()));
              return (
                <button
                  type="button"
                  onClick={async () => {
                    const newPaused = !shelterInfo.is_paused;
                    // Optimistic UI update
                    setShelterInfo((prev: any) => prev ? ({ ...prev, is_paused: newPaused }) : prev);
                    setProfileForm((prev: any) => prev ? ({ ...prev, is_paused: newPaused }) : prev);

                    try {
                      const res = await fetch('/api/adoption/shelter', {
                        method: 'PATCH',
                        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
                        body: JSON.stringify({
                          id: shelterInfo.id,
                          email: shelterInfo.email,
                          is_paused: newPaused
                        }),
                      });
                      const data = await res.json();
                      if (res.ok && data.shelter) {
                        const meta = extractPartnerMeta(data.shelter);
                        const enriched = {
                          ...data.shelter,
                          description: meta.cleanDescription,
                          hours: meta.hours || {},
                          gallery_urls: meta.gallery || [],
                          starting_rate: meta.pricing.startingRate,
                          pricing_type: meta.pricing.pricingType,
                          pricing_note: meta.pricing.pricingNote,
                          avg_rating: meta.avgRating,
                          review_count: meta.reviewCount,
                        };
                        setShelterInfo(enriched);
                        setProfileForm(enriched);
                      } else if (!res.ok) {
                        // Revert on error
                        setShelterInfo((prev: any) => prev ? ({ ...prev, is_paused: !newPaused }) : prev);
                        setProfileForm((prev: any) => prev ? ({ ...prev, is_paused: !newPaused }) : prev);
                        alert(`Failed to update status: ${data.error || 'Please try again.'}`);
                      }
                    } catch (e) {
                      console.error('Failed to toggle shelter pause status:', e);
                      setShelterInfo((prev: any) => prev ? ({ ...prev, is_paused: !newPaused }) : prev);
                      setProfileForm((prev: any) => prev ? ({ ...prev, is_paused: !newPaused }) : prev);
                    }
                  }}
                  disabled={isExpired}
                  title={isExpired ? "Subscribe to enable listing visibility" : "Toggle shelter listing visibility"}
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer ${
                    isExpired
                      ? 'opacity-50 cursor-not-allowed bg-gray-100 border-gray-200 text-gray-400 select-none'
                      : shelterInfo.is_paused
                      ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  {shelterInfo.is_paused ? 'Paused' : 'Active'}
                </button>
              );
            })()}
            {shelterInfo?.status?.toLowerCase() === 'approved' && (
              <>
                <button
                  type="button"
                  onClick={refreshDashboard}
                  disabled={isRefreshing}
                  title="Refresh dashboard data"
                  className="bg-white hover:bg-[#FAF6F2] text-[#2E2419] font-bold py-2.5 px-3 rounded-xl transition-all border border-[#DFD3C7] shadow-2xs flex items-center gap-1.5 cursor-pointer text-xs disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8B5E3C]' : 'text-gray-500'}`} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
                <button
                  onClick={handleOpenAddModal}
                  className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-extrabold py-2.5 px-4 rounded-xl transition-all shadow-sm flex items-center gap-2 cursor-pointer border-none text-xs"
                >
                  <Plus className="w-4 h-4" /> Post a Pet for Adoption
                </button>
              </>
            )}
          </div>
        </div>

        {/* ACCESS CONTROL BRANCHING */}
        {loading ? (
          <div 
            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
            className="bg-white p-12 rounded-2xl border border-[#DFD3C7] shadow-xs text-center max-w-md mx-auto space-y-3"
          >
            <Building2 className="w-10 h-10 text-[#8B5E3C] animate-bounce mx-auto" />
            <p className="text-xs text-[#8B7E7D] font-bold">Verifying shelter administrator credentials...</p>
          </div>
        ) : !shelterEmail ? (
          <div 
            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
            className="bg-white p-8 md:p-12 rounded-2xl border border-[#DFD3C7] shadow-xs text-center max-w-md mx-auto space-y-4"
          >
            <ShieldCheck className="w-12 h-12 text-[#8B5E3C] mx-auto" />
            <h2 className="text-lg font-black text-[#2E2419]">Sign In Required</h2>
            <p className="text-xs text-[#8B7E7D] leading-relaxed">
              Please sign in with your account to access your shelter or rescue organization dashboard.
            </p>
            <div className="pt-2">
              <Link
                href="/account"
                className="inline-block bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 px-6 rounded-xl text-xs transition-all shadow-sm no-underline"
              >
                Sign In / Register Account
              </Link>
            </div>
          </div>
        ) : !shelterInfo ? (
          <div 
            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
            className="bg-white p-8 md:p-12 rounded-2xl border border-[#DFD3C7] shadow-xs text-center max-w-lg mx-auto space-y-4"
          >
            <Building2 className="w-12 h-12 text-amber-700 mx-auto" />
            <h2 className="text-lg font-black text-[#2E2419]">Shelter Access Restricted</h2>
            <p className="text-xs text-gray-600 leading-relaxed">
              You are currently signed in as <strong className="text-gray-900">{shelterEmail}</strong>, but this account is not registered as an approved rescue partner.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
              <Link
                href="/adoption/shelter"
                className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 px-5 rounded-xl text-xs no-underline transition-all shadow-2xs"
              >
                Apply as a Shelter Partner
              </Link>
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="bg-[#FAF6F2] hover:bg-[#F0E6DD] text-gray-700 font-bold py-3 px-5 rounded-xl text-xs border border-[#DFD3C7] cursor-pointer transition-all"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : shelterInfo?.status?.toLowerCase() === 'pending' ? (
          <div 
            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
            className="bg-white p-8 md:p-12 rounded-2xl border border-amber-200 shadow-xs text-center max-w-lg mx-auto space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-800 mx-auto font-bold">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-gray-900">Application Under Review</h2>
            <p className="text-xs text-gray-600 leading-relaxed">
              Your application for <strong>{shelterInfo.org_name}</strong> has been received and is currently under review by our team.
            </p>
            <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 text-xs text-amber-900 text-left space-y-1">
              <p><strong>Registered Email:</strong> {shelterInfo.email}</p>
              <p><strong>Location:</strong> {formatFullAddress(shelterInfo) || 'Not specified'}</p>
              <p><strong>Status:</strong> <span className="bg-amber-200 text-amber-900 font-bold px-2 py-0.5 rounded-md uppercase text-[10px]">PENDING APPROVAL</span></p>
            </div>
            <p className="text-xs text-gray-400">
              We will send an email confirmation to <strong>{shelterInfo.email}</strong> as soon as your account is approved. Posting pets will be enabled once approved.
            </p>
          </div>
        ) : shelterInfo?.status?.toLowerCase() === 'rejected' ? (
          <div 
            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
            className="bg-white p-8 md:p-12 rounded-2xl border border-red-200 shadow-xs text-center max-w-lg mx-auto space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 mx-auto font-bold">
              <Trash2 className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-gray-900">Application Not Approved</h2>
            <p className="text-xs text-gray-600 leading-relaxed">
              Thank you for your interest. At this time, the application for <strong>{shelterInfo.org_name}</strong> was not approved for partner posting access.
            </p>
            
            {shelterInfo.rejection_reason && (
              <div className="bg-red-50 p-4 rounded-xl border border-red-200 text-xs text-red-900 text-left space-y-1">
                <p className="font-bold text-red-800">Reason Provided by Reviewer:</p>
                <p className="italic">"{shelterInfo.rejection_reason}"</p>
              </div>
            )}

            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 text-xs text-gray-700 text-left space-y-1">
              <p><strong>Organization:</strong> {shelterInfo.org_name}</p>
              <p><strong>Email:</strong> {shelterInfo.email}</p>
              <p><strong>Status:</strong> <span className="bg-red-100 text-red-800 font-bold px-2 py-0.5 rounded-md uppercase text-[10px]">NOT APPROVED</span></p>
            </div>

            <p className="text-xs text-gray-500">
              You may update your organization information or credentials and re-submit your application for review anytime below.
            </p>

            <div className="pt-2 flex flex-col gap-2">
              <button
                onClick={() => {
                  setReapplyFormData({
                    org_name: shelterInfo.org_name || '',
                    tax_id: shelterInfo.tax_id || '',
                    email: shelterInfo.email || '',
                    phone: shelterInfo.phone || '',
                    address: shelterInfo.address || '',
                    city: shelterInfo.city || '',
                    state: shelterInfo.state || '',
                    zip: shelterInfo.zip || '',
                    website: shelterInfo.website || '',
                    org_photo_url: shelterInfo.org_photo_url || ''
                  });
                  setIsReapplyOpen(true);
                }}
                className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 px-4 rounded-xl transition-all border-none cursor-pointer text-xs"
              >
                Update Details & Re-apply Now &rarr;
              </button>
              <Link href="/?layer=adopt" className="text-xs font-bold text-gray-500 hover:underline">
                &larr; Browse Adoptable Pets
              </Link>
            </div>
          </div>
        ) : (
          /* APPROVED SHELTER DASHBOARD (FULL ACCESS) */
          <div className="space-y-6">

            {/* STATUS TABS */}
        <div 
          style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
          className="flex items-center justify-between flex-wrap gap-3 bg-white p-2 rounded-2xl border border-[#DFD3C7] shadow-xs"
        >
          <div className="flex gap-2 flex-wrap">
            {(['overview', 'available', 'pending', 'adopted', 'inquiries', 'applications', 'profile', 'reviews', 'all'] as const).map(tab => {
              const cleanShelterEmail = (shelterInfo?.email || shelterEmail || '').toLowerCase().trim();
              const sortedInqMsgs = [...inquiries].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
              const threadKeys = new Set<string>();
              sortedInqMsgs.forEach(m => {
                const s = (m.sender_email || '').toLowerCase().trim();
                const r = (m.receiver_email || '').toLowerCase().trim();
                const adopter = s === cleanShelterEmail ? r : s;
                if (adopter) threadKeys.add(`${m.pet_id}_${adopter}`);
              });

              const count = tab === 'inquiries'
                ? threadKeys.size
                : tab === 'reviews'
                ? reviewsList.length
                : tab === 'applications'
                ? applications.length
                : tab === 'profile' || tab === 'overview'
                ? null
                : pets.filter(p => tab === 'all' || p.status === tab).length;
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setSelectedIds([]);
                    if (tab === 'reviews' && shelterInfo?.id) {
                      fetchShelterReviews(shelterInfo.id);
                    }
                    if (tab === 'applications' && shelterInfo?.id) {
                      fetchApplications(shelterInfo.id);
                    }
                    if (tab === 'inquiries' && shelterInfo?.id && shelterInfo?.email) {
                      fetchShelterInquiries(shelterInfo.id, shelterInfo.email);
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold capitalize transition-all cursor-pointer border-none flex items-center gap-1.5 ${
                    activeTab === tab 
                      ? 'bg-[#8B5E3C] text-white shadow-md shadow-[#8B5E3C]/20' 
                      : 'bg-transparent text-[#8B7E7D] hover:bg-[#FAF6F2] hover:text-[#2E2419]'
                  }`}
                >
                  {tab === 'overview' ? (
                    <>
                      <BarChart3 className="w-3.5 h-3.5" /> Overview
                    </>
                  ) : tab === 'inquiries' ? (
                    <>
                      <MessageSquare className="w-3.5 h-3.5" /> Inquiries ({count})
                    </>
                  ) : tab === 'applications' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Applications ({count})
                    </>
                  ) : tab === 'profile' ? (
                    <>
                      <Building2 className="w-3.5 h-3.5" /> Profile
                    </>
                  ) : tab === 'reviews' ? (
                    <>
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> Reviews ({count})
                    </>
                  ) : (
                    <>{tab} ({count})</>
                  )}
                </button>
              );
            })}
          </div>

          {/* Sort Dropdown */}
          {activeTab !== 'inquiries' && activeTab !== 'overview' && activeTab !== 'applications' && (
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <span className="font-bold">Sort:</span>
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as any)}
                className="bg-white border border-[#DFD3C7] rounded-xl px-3 py-1.5 text-xs font-semibold text-[#2E2419] shadow-2xs"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="alpha">Alphabetical</option>
              </select>
            </div>
          )}
        </div>

        {activeTab === 'overview' ? (
          <div className="space-y-6">
            {/* 3 Stat Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white p-6 rounded-2xl border border-[#DFD3C7] shadow-xs"
              >
                <p className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider">Total Inquiries</p>
                <p className="text-3xl font-black text-[#2E2419] mt-2">
                  {(() => {
                    const cleanShelterEmail = (shelterInfo?.email || shelterEmail || '').toLowerCase().trim();
                    const threadKeys = new Set<string>();
                    inquiries.forEach(m => {
                      const s = (m.sender_email || '').toLowerCase().trim();
                      const r = (m.receiver_email || '').toLowerCase().trim();
                      const adopter = s === cleanShelterEmail ? r : s;
                      if (adopter) threadKeys.add(`${m.pet_id}_${adopter}`);
                    });
                    return threadKeys.size;
                  })()}
                </p>
              </div>

              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white p-6 rounded-2xl border border-[#DFD3C7] shadow-xs"
              >
                <p className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider">Search Status</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className={`w-3 h-3 rounded-full ${shelterInfo?.is_paused ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  <span className="text-lg font-black text-[#2E2419]">
                    {shelterInfo?.is_paused ? 'Paused' : 'Active in Search'}
                  </span>
                </div>
              </div>

              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white p-6 rounded-2xl border border-[#DFD3C7] shadow-xs"
              >
                <p className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider">Total Pets Listed</p>
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-lg font-black text-[#2E2419]">
                    {pets.filter(p => p.status === 'available').length} <span className="text-xs font-semibold text-[#8B7E7D]">Available</span> / {pets.length} <span className="text-xs font-semibold text-[#8B7E7D]">Total</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white p-6 rounded-2xl border border-[#DFD3C7] shadow-xs"
            >
              <h3 className="text-sm font-extrabold text-[#2E2419] mb-3">Quick Actions</h3>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  🐾 Post a Pet for Adoption
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveTab('profile'); setIsEditingProfile(true); }}
                  className="px-4 py-2.5 rounded-xl bg-[#FAF6F2] border border-[#E2D5C8] text-[#2E2419] font-bold text-xs hover:bg-[#F0E6DD] transition-colors cursor-pointer"
                >
                  ✏️ Edit Shelter Profile
                </button>
                <Link
                  href="/?layer=adopt"
                  className="px-4 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 font-bold text-xs hover:bg-blue-100 transition-colors"
                  style={{ textDecoration: 'none' }}
                >
                  🔍 View Adoptable Pets on Map
                </Link>
              </div>
            </div>
            <ShelterEventsCard />
          </div>
        ) : activeTab === 'inquiries' ? (
          <div className="bg-white p-6 rounded-3xl border border-[#E8DDD4] space-y-4">
            {(() => {
              const cleanShelterEmail = (shelterInfo?.email || shelterEmail || '').toLowerCase().trim();
              const sortedInqMsgs = [...inquiries].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
              const threadMap = new Map<string, {
                threadId: string;
                petId: string;
                adopterEmail: string;
                petName: string;
                species: string;
                petStatus: string;
                latestMessage: string;
                latestTimestamp: string;
                unreadCount: number;
                messageCount: number;
                shelterReplied: boolean;
              }>();

              for (const msg of sortedInqMsgs) {
                const sender = (msg.sender_email || '').toLowerCase().trim();
                const receiver = (msg.receiver_email || '').toLowerCase().trim();
                const adopterEmail = sender === cleanShelterEmail ? receiver : sender;
                if (!adopterEmail) continue;

                const isShelterSender = sender === cleanShelterEmail;
                const threadKey = `${msg.pet_id}_${adopterEmail}`;
                if (!threadMap.has(threadKey)) {
                  threadMap.set(threadKey, {
                    threadId: threadKey,
                    petId: msg.pet_id,
                    adopterEmail: adopterEmail,
                    petName: msg.adoption_pets?.name || 'Pet',
                    species: msg.adoption_pets?.species || 'pet',
                    petStatus: msg.adoption_pets?.status || 'available',
                    latestMessage: msg.message,
                    latestTimestamp: msg.created_at,
                    unreadCount: (!msg.read && !isShelterSender) ? 1 : 0,
                    messageCount: 1,
                    shelterReplied: isShelterSender,
                    archived: !!msg.archived
                  });
                } else {
                  const existing = threadMap.get(threadKey)!;
                  existing.messageCount += 1;
                  if (!msg.read && !isShelterSender) {
                    existing.unreadCount += 1;
                  }
                  if (isShelterSender) {
                    existing.shelterReplied = true;
                  }
                  if (msg.archived) {
                    existing.archived = true;
                  }
                }
              }

              let threads = Array.from(threadMap.values());
              if (inquiryFilter === 'archived') {
                threads = threads.filter(t => t.archived === true);
              } else {
                threads = threads.filter(t => !t.archived);
                if (inquiryFilter === 'unread') {
                  threads = threads.filter(t => t.unreadCount > 0);
                } else if (inquiryFilter === 'replied') {
                  threads = threads.filter(t => t.shelterReplied);
                }
              }
              
              threads.sort((a, b) => new Date(b.latestTimestamp).getTime() - new Date(a.latestTimestamp).getTime());

              return (
                <div 
                  style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                  className="bg-white rounded-2xl border border-[#DFD3C7] p-6 shadow-xs"
                >
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                    <div>
                      <h3 className="text-base font-black text-[#2E2419] flex items-center gap-2">
                        <MessageSquare className="w-5 h-5 text-[#8B5E3C]" /> Adopter Inquiries & Messages
                      </h3>
                      <p className="text-xs text-[#8B7E7D] mt-0.5">Incoming conversation threads from prospective adopters</p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                      <div className="flex bg-[#FAF6F2] p-1 rounded-xl border border-[#E2D5C8]">
                        <button onClick={() => setInquiryFilter('all')} className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-none ${inquiryFilter === 'all' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>All</button>
                        <button onClick={() => setInquiryFilter('unread')} className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-none ${inquiryFilter === 'unread' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>Unread</button>
                        <button onClick={() => setInquiryFilter('replied')} className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-none ${inquiryFilter === 'replied' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>Replied</button>
                        <button onClick={() => setInquiryFilter('archived')} className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border-none ${inquiryFilter === 'archived' ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>Archived</button>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="bg-[#FAF6F2] border border-[#E2D5C8] text-[#8B5E3C] text-xs font-bold px-3 py-1.5 rounded-xl hidden sm:inline-block">
                          {threads.length} {threads.length === 1 ? 'conversation' : 'conversations'}
                        </span>
                        <button
                          onClick={() => shelterInfo?.id && fetchShelterInquiries(shelterInfo.id, shelterInfo.email)}
                          className="p-2 rounded-xl hover:bg-[#FAF6F2] transition-colors cursor-pointer border-none"
                          title="Refresh inquiries"
                          disabled={inquiriesLoading}
                        >
                          <RefreshCw className={`w-4 h-4 text-[#8B7E7D] ${inquiriesLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {inquiriesLoading ? (
                    <div className="text-center py-10 text-xs text-gray-400 font-bold">Loading conversation threads…</div>
                  ) : threads.length === 0 ? (
                    <div className="text-center py-12 bg-[#FAF6F2] rounded-2xl border border-[#E2D5C8] space-y-2">
                      <MessageSquare className="w-8 h-8 text-[#8B5E3C]/40 mx-auto" />
                      <p className="font-bold text-xs text-[#2E2419]">No adopter inquiries found</p>
                      <p className="text-[11px] text-[#8B7E7D]">Try changing your filters or check back later.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#FAF6F2] max-h-[600px] overflow-y-auto pr-2">
                      {threads.map(thread => {
                        const isStale = thread.petStatus === 'adopted' && !thread.shelterReplied;
                        
                        return (
                          <div key={thread.threadId} className={`py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs transition-opacity ${isStale ? 'opacity-50 grayscale hover:opacity-75' : ''}`}>
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                {thread.unreadCount > 0 ? (
                                  <div className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)] animate-pulse" title="Unread" />
                                ) : (
                                  <div className="w-2 h-2 rounded-full bg-gray-300" title="Read" />
                                )}
                                <span className="font-bold text-[#2E2419] text-sm">{thread.adopterEmail}</span>
                                <span className="text-[10px] text-[#8B7E7D]">&bull; {getDaysAgo(thread.latestTimestamp)}</span>
                                {thread.unreadCount > 0 && (
                                  <span className="bg-red-50 text-red-600 border border-red-200 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                                    {thread.unreadCount > 1 ? `${thread.unreadCount} New` : 'New'}
                                  </span>
                                )}
                                <span className="bg-[#FAF6F2] text-[#8B5E3C] border border-[#E2D5C8] text-[10px] font-semibold px-2 py-0.5 rounded-full">
                                  {thread.messageCount} {thread.messageCount === 1 ? 'msg' : 'msgs'}
                                </span>
                                {isStale && (
                                  <span className="text-[10px] font-bold text-gray-400 italic">
                                    Pet has since been adopted
                                  </span>
                                )}
                              </div>
                              <p className="text-gray-700 font-medium line-clamp-2 italic ml-4">"{thread.latestMessage}"</p>
                              <div className="flex items-center gap-1.5 ml-4 mt-1">
                                <p className="text-[11px] text-[#8B5E3C] font-bold">
                                  Regarding: {thread.petName}
                                </p>
                                <span className={`text-[9px] uppercase tracking-wider px-2 py-0.5 rounded-full font-bold ${
                                  thread.petStatus === 'available' ? 'bg-emerald-100 text-emerald-800' :
                                  thread.petStatus === 'pending' ? 'bg-amber-100 text-amber-800' :
                                  'bg-purple-100 text-purple-800'
                                }`}>
                                  {thread.petStatus}
                                </span>
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center gap-2">
                              {thread.petStatus !== 'adopted' && (
                                <button
                                  type="button"
                                  onClick={() => handleDirectMarkAdopted(thread.petId)}
                                  className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-center gap-1 shrink-0 transition-all shadow-2xs border-none cursor-pointer"
                                  title="Mark as Adopted"
                                >
                                  🏆 Mark Adopted
                                </button>
                              )}
                              <Link
                                href={`/adoption/messages/${thread.petId}?adopter=${encodeURIComponent(thread.adopterEmail)}`}
                                className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 no-underline shrink-0 transition-all shadow-2xs"
                              >
                                <MessageSquare className="w-3.5 h-3.5" /> View Thread &rarr;
                              </Link>
                              <button
                                onClick={() => handleToggleArchiveThread(thread.petId, thread.adopterEmail, !!thread.archived)}
                                title={thread.archived ? 'Restore Conversation' : 'Archive Conversation'}
                                className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                                  thread.archived
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-600 hover:bg-emerald-100'
                                    : 'bg-gray-50 border-gray-200 text-gray-400 hover:text-red-500 hover:bg-red-50 hover:border-red-200'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : activeTab === 'profile' ? (
          <div className="space-y-6">
            {/* Header controls */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white rounded-2xl p-5 border border-[#DFD3C7] shadow-xs flex items-center justify-between flex-wrap gap-3"
            >
              <div>
                <h2 className="text-base font-black text-[#2E2419] flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#8B5E3C]" /> Shelter & Organization Profile
                </h2>
                <p className="text-xs text-[#8B7E7D] mt-0.5">
                  Update your contact details, website, logo photo, and organization location.
                </p>
              </div>

              {!isEditingProfile ? (
                <button
                  onClick={() => { setIsEditingProfile(true); setProfileForm({ ...shelterInfo }); setProfileSaveError(''); }}
                  className="flex items-center gap-1.5 text-xs font-bold text-[#8B5E3C] border border-[#DFD3C7] bg-[#FAF6F2] hover:bg-[#F0E6DD] px-4 py-2 rounded-xl transition-all cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Profile
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    onClick={() => { setIsEditingProfile(false); setProfileForm({ ...shelterInfo }); setProfileSaveError(''); }}
                    className="text-xs font-bold text-[#8B7E7D] border border-[#DFD3C7] bg-[#FAF6F2] hover:bg-[#F0E6DD] px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveProfile}
                    disabled={savingProfile}
                    className="flex items-center gap-1.5 text-xs font-bold text-white bg-[#8B5E3C] hover:bg-[#734A2E] disabled:opacity-60 px-4 py-2 rounded-xl transition-all shadow-xs cursor-pointer border-none"
                  >
                    {savingProfile ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              )}
            </div>

            {profileSaveError && (
              <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 text-xs text-red-600 font-bold">
                {profileSaveError}
              </div>
            )}

            {/* Basic Info Card */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white rounded-2xl border border-[#DFD3C7] shadow-xs overflow-hidden"
            >
              <div className="bg-[#FAF5EE] px-5 py-3.5 border-b border-[#EADBCE] flex items-center justify-between">
                <h3 className="font-extrabold text-sm text-[#2E2419] flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-amber-100 text-amber-900 flex items-center justify-center text-xs">
                    🏢
                  </span>
                  Organization Information
                </h3>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">Organization / Rescue Name</label>
                  {isEditingProfile && shelterInfo?.status !== 'approved' ? (
                    <input
                      type="text"
                      value={profileForm.org_name || ''}
                      onChange={e => setProfileForm({ ...profileForm, org_name: e.target.value })}
                      className="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-sm text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                    />
                  ) : (
                    <div>
                      <p className="text-sm font-bold text-[#2E2419]">{profileForm.org_name || '—'}</p>
                      {shelterInfo?.status === 'approved' && (
                        <p className="text-[11px] text-[#8B7E7D] mt-0.5 italic">Contact support to update your verified organization name or EIN/Tax ID.</p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">EIN / Tax ID</label>
                  {isEditingProfile && shelterInfo?.status !== 'approved' ? (
                    <input
                      type="text"
                      value={profileForm.tax_id || ''}
                      onChange={e => setProfileForm({ ...profileForm, tax_id: e.target.value })}
                      className="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-sm text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                      placeholder="12-3456789"
                    />
                  ) : (
                    <div>
                      <p className="text-sm font-bold text-[#2E2419]">{profileForm.tax_id || '—'}</p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">Contact Email</label>
                  <p className="text-sm font-bold text-[#2E2419] bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 inline-block">
                    {profileForm.email || '—'}
                  </p>
                  <p className="text-[11px] text-[#8B7E7D] mt-0.5">Verified email associated with account login credentials.</p>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">Phone Number</label>
                  {isEditingProfile ? (
                    <input
                      type="tel"
                      value={profileForm.phone || ''}
                      onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })}
                      className="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-sm text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                      placeholder="(555) 000-0000"
                    />
                  ) : (
                    <p className="text-sm font-bold text-[#2E2419]">{profileForm.phone || '—'}</p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">Website URL</label>
                  {isEditingProfile ? (
                    <input
                      type="url"
                      value={profileForm.website || ''}
                      onChange={e => setProfileForm({ ...profileForm, website: e.target.value })}
                      className="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-sm text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                      placeholder="https://..."
                    />
                  ) : profileForm.website ? (
                    <a href={profileForm.website} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-[#8B5E3C] hover:underline">
                      {profileForm.website}
                    </a>
                  ) : (
                    <p className="text-sm text-gray-400">—</p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-[#4A3E3D] block mb-1">Organization Logo</label>
                  {isEditingProfile ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-3">
                        {profileForm.org_photo_url ? (
                          <img src={profileForm.org_photo_url} alt="Logo preview" className="w-14 h-14 rounded-2xl object-cover border border-[#DFD3C7]" />
                        ) : (
                          <div className="w-14 h-14 rounded-2xl bg-[#FAF6F2] border border-dashed border-[#DFD3C7] flex items-center justify-center text-[#8B7E7D] text-[10px] font-bold">No logo</div>
                        )}
                        <label className="px-4 py-2.5 rounded-full bg-white border border-[#E8DDD4] text-[#8B5E3C] text-xs font-bold cursor-pointer">
                          {profileForm.org_photo_url ? 'Change logo' : 'Upload logo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            data-testid="shelter-logo-upload"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              const dataUrl = await readLogoFile(f);
                              if (dataUrl) setProfileForm((prev: any) => ({ ...prev, org_photo_url: dataUrl }));
                            }}
                          />
                        </label>
                        {profileForm.org_photo_url && (
                          <button
                            type="button"
                            onClick={() => setProfileForm((prev: any) => ({ ...prev, org_photo_url: '' }))}
                            className="text-xs font-bold text-gray-500 underline bg-transparent border-none cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8B7E7D]">JPG, PNG or WebP, up to 2 MB. If left empty we try to use your website&apos;s logo.</p>
                    </div>
                  ) : profileForm.org_photo_url ? (
                    <div className="flex items-center gap-3">
                      <img src={profileForm.org_photo_url} alt="Shelter logo" className="w-14 h-14 rounded-2xl object-cover border border-[#DFD3C7] shadow-2xs" />
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400">—</p>
                  )}
                </div>
              </div>
            </div>

            {/* Location Card */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white rounded-2xl border border-[#DFD3C7] shadow-xs overflow-hidden"
            >
              <div className="bg-[#FAF5EE] px-5 py-3.5 border-b border-[#EADBCE] flex items-center justify-between">
                <h3 className="font-extrabold text-sm text-[#2E2419] flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center text-xs">
                    📍
                  </span>
                  Organization Location
                </h3>
              </div>

              <div className="p-5 sm:p-6">
                {isEditingProfile ? (
                  <CityAutocompleteInput
                    label="Address / Location *"
                    value={profileForm.city || profileForm.address || ''}
                    onChange={val => setProfileForm({ ...profileForm, city: val, address: val })}
                    placeholder="e.g. 1239 Lexington Rd, Louisville, KY"
                    inputClassName="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-sm text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                    required
                  />
                ) : (
                  <p className="text-sm font-bold text-[#2E2419]">
                    {formatFullAddress(profileForm) || '—'}
                  </p>
                )}
              </div>
            </div>

            {/* Hours of Operation */}
            {isEditingProfile ? (
              <PartnerHoursEditor
                hours={profileForm.hours}
                onChange={h => setProfileForm({ ...profileForm, hours: h })}
                showEmergencyToggle={false}
              />
            ) : (
              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white rounded-2xl border border-[#DFD3C7] shadow-xs overflow-hidden"
              >
                <div className="bg-[#FAF5EE] px-5 py-3.5 border-b border-[#EADBCE] flex items-center justify-between">
                  <h3 className="font-extrabold text-sm text-[#2E2419] flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-blue-100 text-blue-900 flex items-center justify-center text-xs">
                      🕒
                    </span>
                    Visiting Hours & Adoption Center Schedule
                  </h3>
                </div>
                <div className="p-5 sm:p-6 text-xs text-[#2E2419] font-bold">
                  {formatPartnerHoursSummary(shelterInfo.hours)}
                </div>
              </div>
            )}

            {isEditingProfile && (
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => { setIsEditingProfile(false); setProfileForm({ ...shelterInfo }); setProfileSaveError(''); }}
                  className="text-xs font-bold text-[#8B7E7D] border border-[#DFD3C7] bg-[#FAF6F2] px-5 py-3 rounded-full cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="shelter-profile-save-bottom"
                  onClick={handleSaveProfile}
                  disabled={savingProfile}
                  className="text-xs font-bold text-white bg-[#8B5E3C] disabled:opacity-60 px-6 py-3 rounded-full cursor-pointer border-none"
                >
                  {savingProfile ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            )}

            {/* Account & Billing Card */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-amber-50/70 rounded-2xl p-5 border border-amber-200/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
            >
              <div>
                <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider mb-1">Account & Billing Settings</h3>
                <p className="text-xs text-amber-800">Manage your business subscription, billing details, and account deletion on your unified Account page.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href="/account"
                  className="flex items-center gap-1.5 text-xs font-bold text-white bg-[#8B5E3C] hover:bg-[#734A2E] rounded-xl px-4 py-2.5 transition-colors shadow-sm cursor-pointer"
                >
                  Manage Account on /account →
                </Link>
              </div>
            </div>
          </div>
        ) : activeTab === 'applications' ? (
          <div data-testid="shelter-applications" className="space-y-3">
            {applicationsLoading && applications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#DFD3C7] p-8 text-center text-sm text-[#8B7E7D]">Loading applications…</div>
            ) : applications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#DFD3C7] p-8 text-center space-y-1">
                <p className="font-extrabold text-[#2E2419] text-sm">No applications yet</p>
                <p className="text-xs text-[#8B7E7D]">When someone taps "Apply to adopt" on one of your pets, it shows up here.</p>
              </div>
            ) : (
              applications.map((a: any) => {
                const ans = a.answers || {};
                const petName = a.adoption_pets?.name || 'Pet';
                return (
                  <div key={a.id} className="bg-white rounded-2xl border border-[#DFD3C7] p-4 sm:p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <p className="text-sm font-black text-[#2E2419]">{a.applicant_name} <span className="font-semibold text-[#8B7E7D]">wants to adopt</span> {petName}</p>
                        <p className="text-xs text-[#8B7E7D]">{new Date(a.created_at).toLocaleDateString()}{ans.phone ? ` • ${ans.phone}` : ''}</p>
                      </div>
                      <select
                        value={a.status || 'new'}
                        onChange={e => updateApplicationStatus(a.id, e.target.value)}
                        className="text-xs font-bold py-2 px-3 rounded-xl border border-[#DFD3C7] bg-[#FAF6F2] text-[#2E2419] cursor-pointer"
                      >
                        <option value="new">New</option>
                        <option value="reviewing">Reviewing</option>
                        <option value="approved">Approved</option>
                        <option value="declined">Declined</option>
                      </select>
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                      {([['Home', ans.home], ['Yard', ans.yard], ['Other pets', ans.other_pets], ['Experience', ans.experience]] as Array<[string, string]>)
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <div key={k}>
                            <dt className="text-[11px] font-bold uppercase tracking-wide text-[#8B7355]">{k}</dt>
                            <dd className="text-[#2E2419]">{v}</dd>
                          </div>
                        ))}
                    </dl>
                    {ans.why && (
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[#8B7355]">Why they want to adopt</p>
                        <p className="text-sm text-[#2E2419] leading-relaxed">{ans.why}</p>
                      </div>
                    )}
                    <Link
                      href={`/adoption/messages/${a.pet_id}?adopter=${encodeURIComponent(a.applicant_email)}`}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8B5E3C] no-underline"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Message {a.applicant_name}
                    </Link>
                  </div>
                );
              })
            )}
          </div>
        ) : activeTab === 'reviews' ? (
          <div className="space-y-6">
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white rounded-2xl border border-[#DFD3C7] shadow-xs p-6"
            >
              <div className="flex items-center justify-between gap-4 flex-wrap pb-4 border-b border-[#E2D5C8]">
                <div>
                  <h2 className="text-base font-black text-[#2E2419]">Adopter Reviews & Community Feedback</h2>
                  <p className="text-xs text-[#8B7E7D]">Feedback left by adopters and supporters for your rescue</p>
                </div>
                <div className="flex items-center gap-2 bg-[#FAF6F2] px-3.5 py-2 rounded-xl border border-[#E2D5C8]">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  <span className="text-sm font-black text-[#2E2419]">
                    {reviewsList.length > 0
                      ? (reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1)
                      : shelterInfo.avg_rating > 0
                      ? shelterInfo.avg_rating.toFixed(1)
                      : 'New'}
                  </span>
                  <span className="text-xs text-[#8B7E7D]">({reviewsList.length} {reviewsList.length === 1 ? 'review' : 'reviews'})</span>
                </div>
              </div>

              <div className="pt-5 space-y-3">
                {loadingReviews ? (
                  <div className="text-center py-10 text-[#8B7E7D]">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#8B5E3C]" />
                    <p className="text-xs mt-2">Loading reviews...</p>
                  </div>
                ) : reviewsList.length === 0 ? (
                  <div className="text-center py-10 text-[#8B7E7D] space-y-2">
                    <Star className="w-8 h-8 mx-auto opacity-30 text-amber-500" />
                    <p className="text-sm font-bold text-[#2E2419]">No reviews yet</p>
                    <p className="text-xs">When adopters leave feedback for your shelter, it will appear here.</p>
                  </div>
                ) : (
                  reviewsList.map((r, i) => (
                    <div key={r.id || i} className="bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-[#8B5E3C] text-white text-xs font-bold flex items-center justify-center">
                            {(r.ownerName || 'A')[0].toUpperCase()}
                          </div>
                          <div>
                            <p className="text-xs font-black text-[#2E2419]">{r.ownerName || 'Verified Adopter'}</p>
                            <p className="text-[10px] text-[#8B7E7D]">{r.createdAt ? new Date(r.createdAt).toLocaleDateString() : ''}</p>
                          </div>
                        </div>
                        <div className="flex items-center text-amber-400">
                          {[...Array(r.rating || 5)].map((_, idx) => (
                            <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-[#4A3E3D] italic">&quot;{r.reviewText}&quot;</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* FILTERS & SEARCH BAR */}
            <div 
              style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
              className="bg-white p-4 rounded-2xl border border-[#DFD3C7] shadow-xs grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs"
            >
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search by pet name/breed…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl pl-9 pr-3 py-2 text-xs text-[#2E2419] focus:outline-none focus:border-[#8B5E3C] focus:ring-2 focus:ring-[#8B5E3C]/20"
                />
              </div>

              <select
                value={speciesFilter}
                onChange={e => setSpeciesFilter(e.target.value)}
                className="bg-[#FAF6F2] border border-[#E2D5C8] text-[#2E2419] rounded-xl px-3 py-2 text-xs font-medium"
              >
                <option value="all">All Species</option>
                <option value="dog">Dog</option>
                <option value="cat">Cat</option>
                <option value="other">Other</option>
              </select>

              <select
                value={ageFilter}
                onChange={e => setAgeFilter(e.target.value)}
                className="bg-[#FAF6F2] border border-[#E2D5C8] text-[#2E2419] rounded-xl px-3 py-2 text-xs font-medium"
              >
                <option value="all">All Ages</option>
                <option value="puppy">Puppy/Kitten</option>
                <option value="young">Young</option>
                <option value="adult">Adult</option>
                <option value="senior">Senior</option>
              </select>

              <select
                value={sizeFilter}
                onChange={e => setSizeFilter(e.target.value)}
                className="bg-[#FAF6F2] border border-[#E2D5C8] text-[#2E2419] rounded-xl px-3 py-2 text-xs font-medium"
              >
                <option value="all">All Sizes</option>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
              </select>
            </div>

            {/* BULK ACTIONS BAR */}
            {selectedIds.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 p-3 px-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 animate-fade-in">
                <span className="font-bold">{selectedIds.length} listings selected</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleBulkAction('available')}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-xl border-none cursor-pointer"
                  >
                    Mark Available
                  </button>
                  <button
                    onClick={() => handleBulkAction('pending')}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3 py-1.5 rounded-xl border-none cursor-pointer"
                  >
                    Mark Pending
                  </button>
                  <button
                    onClick={() => handleBulkAction('adopted')}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-3 py-1.5 rounded-xl border-none cursor-pointer"
                  >
                    Mark Adopted
                  </button>
                  <button
                    onClick={() => handleBulkAction('delete')}
                    className="bg-red-600 hover:bg-red-700 text-white font-bold px-3 py-1.5 rounded-xl border-none cursor-pointer"
                  >
                    Delete Selected
                  </button>
                </div>
              </div>
            )}

            {/* LIST VIEW */}
            {loading ? (
              <div className="text-center py-20 text-xs text-[#8B7E7D] font-medium">Loading shelter listings…</div>
            ) : filteredPets.length === 0 ? (
              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white p-12 rounded-2xl border border-[#DFD3C7] text-center space-y-3 shadow-xs"
              >
                <PawPrint className="w-10 h-10 text-[#8B5E3C]/30 mx-auto" />
                <p className="font-extrabold text-[#2E2419] text-sm">No pet listings match this view</p>
                <button
                  onClick={handleOpenAddModal}
                  className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white text-xs font-bold py-2.5 px-4 rounded-xl cursor-pointer border-none shadow-xs"
                >
                  Add First Pet
                </button>
              </div>
            ) : (
              <div 
                style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white rounded-2xl border border-[#DFD3C7] overflow-hidden shadow-xs"
              >
                <div className="p-3.5 bg-[#FAF5EE] border-b border-[#EADBCE] flex items-center gap-3 text-xs font-extrabold text-[#2E2419]">
                  <input
                    type="checkbox"
                    checked={selectedIds.length === filteredPets.length && filteredPets.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded text-[#8B5E3C]"
                  />
                  <span className="flex-1">Pet Listing</span>
                  <span className="w-24 text-center hidden sm:inline">Status</span>
                  <span className="w-28 text-center hidden md:inline">Posted</span>
                  <span className="w-56 text-right">Quick Actions</span>
                </div>

            <div className="divide-y divide-gray-100">
              {filteredPets.map(pet => (
                <div key={pet.id} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-amber-50/30 transition-colors">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(pet.id)}
                      onChange={() => toggleSelectPet(pet.id)}
                      className="rounded text-[#8B5E3C] w-4 h-4"
                    />

                    <PetPhotoCarousel photoUrls={pet.photo_urls} petType={pet.species} className="w-14 h-14 rounded-2xl shrink-0" />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-sm text-gray-900 truncate">{pet.name}</h3>
                        <span className="text-xs text-gray-400">({pet.sex})</span>
                      </div>
                      <p className="text-xs text-gray-500 truncate">{pet.breed} &bull; {pet.age} &bull; {pet.size}</p>
                      {pet.adoption_fee && <p className="text-[11px] font-bold text-[#8B5E3C]">Fee: {pet.adoption_fee}</p>}
                    </div>
                  </div>

                  {pet.status !== 'adopted' && (
                    <button
                      type="button"
                      data-testid={`shelter-share-pet-${pet.id}`}
                      onClick={async () => {
                        const url = `https://lumobites.net/?layer=adopt&pet=${encodeURIComponent(pet.id)}`;
                        const text = `Meet ${pet.name}! ${pet.name} is looking for a home. See ${pet.sex === 'Female' ? 'her' : pet.sex === 'Male' ? 'him' : 'them'} on Lumo Bites:`;
                        try {
                          if (typeof navigator !== 'undefined' && (navigator as any).share) {
                            await (navigator as any).share({ title: `Adopt ${pet.name}`, text, url });
                          } else {
                            await navigator.clipboard.writeText(`${text} ${url}`);
                            alert('Link copied. Paste it into Facebook, Instagram or a text.');
                          }
                        } catch {}
                      }}
                      className="px-3.5 py-2 rounded-full bg-white border border-[#E8DDD4] text-[#8B5E3C] text-xs font-bold cursor-pointer shrink-0"
                    >
                      Share
                    </button>
                  )}

                  {/* Status Badge - Hidden on mobile, visible on sm+ */}
                  <div className="w-24 text-center shrink-0 hidden sm:block">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold capitalize ${
                      pet.status === 'adopted' ? 'bg-purple-100 text-purple-800' : pet.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {pet.status}
                    </span>
                  </div>

                  {/* Posted duration - Hidden on mobile/tablet */}
                  <div className="w-28 text-center text-xs text-gray-400 font-medium hidden md:block">
                    {getDaysAgo(pet.created_at)}
                  </div>

                  {/* Actions & Status Selector */}
                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t border-gray-100 sm:border-0 w-full sm:w-auto">
                    <select
                      value={pet.status}
                      onChange={e => handleStatusChange(pet.id, e.target.value as 'available' | 'pending' | 'adopted')}
                      className={`text-xs font-bold py-2 px-3 rounded-xl border cursor-pointer focus:outline-none transition-all ${
                        pet.status === 'adopted'
                          ? 'bg-purple-50 text-purple-800 border-purple-200'
                          : pet.status === 'pending'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                      title="Change status"
                    >
                      <option value="available">Available</option>
                      <option value="pending">Pending</option>
                      <option value="adopted">Adopted</option>
                    </select>
                    
                    <div className="flex items-center gap-2">
                      {pet.status === 'adopted' && (
                        <button
                          onClick={() => { setStoryPet(pet); setStoryText(pet.success_story || ''); }}
                          className="px-3 py-2 rounded-xl bg-purple-100 hover:bg-purple-200 text-purple-900 text-xs font-bold cursor-pointer border border-purple-300 shrink-0 min-h-[42px]"
                        >
                          {pet.success_story ? 'Edit happy ending' : 'Add happy ending'}
                        </button>
                      )}
                      <button
                        onClick={() => handleOpenEditModal(pet)}
                        title="Edit Listing"
                        aria-label="Edit listing"
                        className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 active:bg-amber-300 text-amber-900 text-xs font-bold cursor-pointer border border-amber-300 shrink-0 transition-colors flex items-center justify-center gap-1.5 min-w-[42px] min-h-[42px]"
                      >
                        <Edit3 className="w-4 h-4 text-amber-900" />
                        <span className="sm:hidden">Edit</span>
                      </button>
                      <button
                        onClick={() => handleDeletePet(pet.id)}
                        title="Delete Listing"
                        aria-label="Delete listing"
                        className="px-3 py-2 rounded-xl bg-red-100 hover:bg-red-200 active:bg-red-300 text-red-800 text-xs font-bold cursor-pointer border border-red-300 shrink-0 transition-colors flex items-center justify-center gap-1.5 min-w-[42px] min-h-[42px]"
                      >
                        <Trash2 className="w-4 h-4 text-red-700" />
                        <span className="sm:hidden">Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
          </div>
        )}
      </div>
    )}
  </div>

      {/* POST / EDIT PET MODAL */}
      {storyPet && typeof window !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[2147483000] flex items-end sm:items-center justify-center bg-black/50" onClick={() => setStoryPet(null)}>
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-extrabold text-[#24160E]">Happy ending for {storyPet.name}</h3>
            <p className="text-xs text-[#6B5646]">A short note that shows publicly on Lumo Bites. Do not include the adopter's name, phone or address.</p>
            <textarea
              value={storyText}
              onChange={e => setStoryText(e.target.value)}
              maxLength={600}
              rows={5}
              placeholder={`${storyPet.name} found a loving home…`}
              className="w-full rounded-xl border border-[#E8DDD4] px-3 py-2.5 text-sm text-[#24160E] outline-none focus:border-[#8B5E3C]"
            />
            <div className="flex gap-2">
              <button onClick={() => setStoryPet(null)} className="flex-1 py-3 rounded-xl bg-white border border-[#E8DDD4] text-[#8B5E3C] font-bold text-sm cursor-pointer">Cancel</button>
              <button onClick={saveStory} disabled={storySaving} className="flex-1 py-3 rounded-xl bg-[#8B5E3C] text-white font-bold text-sm cursor-pointer border-none disabled:opacity-60">
                {storySaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {isModalOpen && typeof window !== 'undefined' && createPortal(
        <div
          className="modal-overlay fixed inset-0 z-[100000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] sm:p-6 overflow-y-auto"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full flex flex-col max-h-[78dvh] sm:max-h-[90dvh] shadow-2xl overflow-hidden my-auto border border-gray-200"
            onClick={e => e.stopPropagation()}
          >
            {/* STICKY HEADER WITH CLOSE BUTTON */}
            <div className="p-4 sm:p-5 border-b border-gray-200 flex items-center justify-between bg-amber-50/60 shrink-0">
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <div className="w-8 h-8 rounded-xl bg-[#8B5E3C]/10 text-[#8B5E3C] flex items-center justify-center shrink-0">
                  <Edit3 className="w-4 h-4 text-[#8B5E3C]" />
                </div>
                <h3 className="text-base sm:text-lg font-black text-gray-900 truncate">
                  {editingPet ? `Edit Listing — ${editingPet.name}` : 'Post Pet for Adoption'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-9 h-9 rounded-full bg-white hover:bg-gray-100 active:bg-gray-200 text-gray-700 hover:text-gray-900 flex items-center justify-center border border-gray-300 cursor-pointer shrink-0 transition-colors shadow-xs"
                aria-label="Close modal"
                title="Close"
              >
                <X className="w-5 h-5 text-gray-700 stroke-[2.5]" />
              </button>
            </div>

            {/* SCROLLABLE BODY */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs flex-1">
              <form id="petForm" onSubmit={handleSavePet} className="space-y-4">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Pet Name *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 focus:outline-none focus:border-[#8B5E3C]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Species *</label>
                    <select
                      value={formData.species}
                      onChange={e => setFormData({ ...formData, species: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                    >
                      <option value="dog">Dog</option>
                      <option value="cat">Cat</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Breed</label>
                    <input
                      type="text"
                      value={formData.breed}
                      onChange={e => setFormData({ ...formData, breed: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                      placeholder="e.g. Mixed / Labrador"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Age</label>
                    <select
                      value={formData.age}
                      onChange={e => setFormData({ ...formData, age: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2 text-xs sm:text-sm"
                    >
                      <option value="puppy">Puppy/Kitten</option>
                      <option value="young">Young</option>
                      <option value="adult">Adult</option>
                      <option value="senior">Senior</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Size</label>
                    <select
                      value={formData.size}
                      onChange={e => setFormData({ ...formData, size: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2 text-xs sm:text-sm"
                    >
                      <option value="small">Small</option>
                      <option value="medium">Medium</option>
                      <option value="large">Large</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Sex</label>
                    <select
                      value={formData.sex}
                      onChange={e => setFormData({ ...formData, sex: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2 text-xs sm:text-sm"
                    >
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Spayed/Neutered</label>
                    <select
                      value={formData.spayed_neutered ? 'yes' : 'no'}
                      onChange={e => setFormData({ ...formData, spayed_neutered: e.target.value === 'yes' })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2 text-xs sm:text-sm"
                    >
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </div>
                </div>

                {/* PET PHOTOS UPLOAD CONTROL */}
                <div className="space-y-2">
                  <label className="font-bold text-gray-700 block text-xs">
                    Pet Photos <span className="text-red-500 font-extrabold">* (At least 1 photo required)</span>
                  </label>
                  
                  {/* Photo Previews Grid */}
                  {formData.photo_urls.filter(u => u.trim() !== '').length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mb-2">
                      {formData.photo_urls.filter(u => u.trim() !== '').map((url, idx) => (
                        <div key={idx} className="relative group w-full h-24 rounded-2xl overflow-hidden border border-amber-200 bg-gray-100 shadow-xs">
                          <img src={url} alt={`Pet preview ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(idx)}
                            className="absolute top-1 right-1 bg-black/70 hover:bg-red-600 text-white rounded-full p-1 border-none cursor-pointer transition-all shadow-xs"
                            title="Remove photo"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Upload Action Buttons */}
                  <div className="flex flex-wrap gap-2">
                    {/* Take Photo (Camera on Mobile) */}
                    <label className="flex-1 min-w-[130px] bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[#8B5E3C] font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs transition-all shadow-2xs">
                      <Camera className="w-4 h-4 text-[#8B5E3C]" />
                      <span>Take Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handlePhotoFiles}
                        className="hidden"
                      />
                    </label>

                    {/* Choose from Library / Desktop File Picker */}
                    <label className="flex-1 min-w-[130px] bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-xs transition-all shadow-2xs">
                      <Upload className="w-4 h-4 text-gray-500" />
                      <span>Choose Photos</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handlePhotoFiles}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {/* Optional Image URL Input */}
                  <div className="pt-1">
                    <input
                      type="url"
                      placeholder="Or paste image URL (https://…) & press Enter"
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const val = (e.target as HTMLInputElement).value.trim();
                          if (val) {
                            setFormData(prev => ({
                              ...prev,
                              photo_urls: [...prev.photo_urls.filter(u => u.trim() !== ''), val]
                            }));
                            (e.target as HTMLInputElement).value = '';
                          }
                        }
                      }}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2 text-xs"
                    />
                    <p className="text-[10px] text-gray-400 mt-1">Tip: Press Enter to add pasted image URL.</p>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-gray-700 block mb-1">Temperament / Notes</label>
                  <input
                    type="text"
                    placeholder="e.g. Good with kids, low energy, apartment friendly"
                    value={formData.temperament}
                    onChange={e => setFormData({ ...formData, temperament: e.target.value })}
                    className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                  />
                </div>

                <div>
                  <label className="font-bold text-gray-700 block mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={formData.description}
                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                    className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                    placeholder="Tell adopters about this pet's story and personality…"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Adoption Fee ($)</label>
                    <input
                      type="text"
                      placeholder="$150"
                      value={formData.adoption_fee}
                      onChange={e => setFormData({ ...formData, adoption_fee: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                    />
                  </div>
                  <CityAutocompleteInput
                    label="City / Location"
                    value={formData.city}
                    onChange={val => setFormData({ ...formData, city: val })}
                    placeholder="Search city (e.g. Austin, TX)…"
                  />
                </div>
              </form>
            </div>

            {/* STICKY FOOTER ACTIONS */}
            <div className="p-4 sm:p-5 bg-gray-50 border-t border-gray-200 flex items-center justify-end gap-3 shrink-0 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] sm:pb-5">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="bg-gray-200 hover:bg-gray-300 active:bg-gray-400 text-gray-800 font-extrabold px-5 py-2.5 rounded-xl border border-gray-300 cursor-pointer text-xs transition-colors shadow-xs min-h-[42px] flex items-center justify-center"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="petForm"
                className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-extrabold px-6 py-2.5 rounded-xl transition-all cursor-pointer border-none text-xs shadow-md min-h-[42px] flex items-center justify-center"
              >
                {editingPet ? 'Save Changes' : 'Post Pet'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* EDIT SHELTER LOGO / PHOTO MODAL */}
      {showPhotoModal && (
        <div
          className="fixed inset-0 z-[100000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] sm:p-6 overflow-y-auto"
          onClick={() => setShowPhotoModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl relative my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-gray-900">Organization Logo / Photo</h3>
              <button
                type="button"
                onClick={() => setShowPhotoModal(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 hover:text-gray-900 flex items-center justify-center border-none cursor-pointer shrink-0 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-4 h-4 text-gray-600" />
              </button>
            </div>
            <p className="text-xs text-gray-500">Upload your rescue or shelter logo (JPG, PNG or WebP, up to 2 MB).</p>

            <div className="space-y-3 text-xs">
              {editPhotoUrl && (
                <img src={editPhotoUrl} alt="Preview" className="w-20 h-20 rounded-2xl object-cover border border-amber-200 mx-auto" />
              )}
              <label className="block w-full text-center px-4 py-3 rounded-full bg-white border border-[#E8DDD4] text-[#8B5E3C] text-xs font-bold cursor-pointer">
                {editPhotoUrl ? 'Choose a different picture' : 'Choose a picture'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    const dataUrl = await readLogoFile(f);
                    if (dataUrl) setEditPhotoUrl(dataUrl);
                  }}
                />
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveOrgPhoto}
                  className="flex-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-2.5 rounded-xl border-none cursor-pointer"
                >
                  Save Photo
                </button>
                <button
                  type="button"
                  onClick={() => setShowPhotoModal(false)}
                  className="bg-gray-100 text-gray-700 font-bold px-4 py-2.5 rounded-xl border-none cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* RE-APPLICATION FORM MODAL */}
      {isReapplyOpen && typeof window !== 'undefined' && createPortal(
        <div
          className="modal-overlay fixed inset-0 z-[100000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] sm:p-6 overflow-y-auto"
          onClick={() => setIsReapplyOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 max-h-[80vh] overflow-y-auto shadow-2xl relative my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-gray-900">Update Info & Re-apply</h3>
              <button
                type="button"
                onClick={() => setIsReapplyOpen(false)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 hover:text-gray-900 flex items-center justify-center border-none cursor-pointer shrink-0 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-4 h-4 text-gray-600" />
              </button>
            </div>
            <p className="text-xs text-gray-500">Update your organization details below to re-submit your application for admin review.</p>

            <form onSubmit={handleReapplySubmit} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-gray-700 block mb-1">Organization Name *</label>
                <input
                  type="text"
                  required
                  value={reapplyFormData.org_name}
                  onChange={e => setReapplyFormData({ ...reapplyFormData, org_name: e.target.value })}
                  className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 focus:outline-none focus:border-[#8B5E3C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    readOnly
                    value={reapplyFormData.email}
                    className="w-full bg-gray-100 border border-gray-200 rounded-xl p-2.5 text-gray-500 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Tax ID / EIN</label>
                  <input
                    type="text"
                    value={reapplyFormData.tax_id}
                    onChange={e => setReapplyFormData({ ...reapplyFormData, tax_id: e.target.value })}
                    className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">Phone</label>
                  <input
                    type="tel"
                    value={reapplyFormData.phone}
                    onChange={e => setReapplyFormData({ ...reapplyFormData, phone: e.target.value })}
                    className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                  />
                </div>
                <CityAutocompleteInput
                  label="City *"
                  required
                  value={reapplyFormData.city}
                  onChange={val => setReapplyFormData({ ...reapplyFormData, city: val })}
                  placeholder="Search city (e.g. Austin, TX)…"
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">Website / Social URL</label>
                <input
                  type="text"
                  value={reapplyFormData.website}
                  onChange={e => setReapplyFormData({ ...reapplyFormData, website: e.target.value })}
                  className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5"
                />
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="submit"
                  disabled={reapplySubmitting}
                  className="flex-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl transition-all border-none cursor-pointer text-xs"
                >
                  {reapplySubmitting ? 'Submitting…' : 'Submit Re-application'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsReapplyOpen(false)}
                  className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold px-4 py-3 rounded-xl border-none cursor-pointer text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}



      {/* CHAT MODAL FOR SHELTER ADOPTER INQUIRIES */}
      {chatOpen && activeChatInquiry && (
        <ChatModal
          isOpen={chatOpen}
          onClose={() => { setChatOpen(false); setActiveChatInquiry(null); }}
          bookingId={activeChatInquiry.pet_id}
          bookingDetails={`Adoption Inquiry • ${activeChatInquiry.pets?.name || 'Pet'}`}
          currentUserEmail={shelterInfo?.email || ''}
          otherUserName={activeChatInquiry.sender_email === shelterInfo?.email ? (activeChatInquiry.receiver_email?.split('@')[0] || 'Adopter') : (activeChatInquiry.sender_email?.split('@')[0] || 'Adopter')}
          otherUserEmail={activeChatInquiry.sender_email === shelterInfo?.email ? activeChatInquiry.receiver_email : activeChatInquiry.sender_email}
          otherUserType="user"
          onReport={async (email, type) => {
            if (!email) return;
            const reason = window.prompt("Please state the reason for reporting this user/conversation:");
            if (!reason || !reason.trim()) return;
            try {
              const res = await fetch('/api/reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  reported_email: email,
                  reporter_email: shelterInfo?.email || 'anonymous@lumobites.net',
                  reason: reason.trim(),
                  details: `Shelter adopter inquiry report for pet ID: ${activeChatInquiry?.pet_id}`,
                  reported_type: type || 'user',
                }),
              });
              if (res.ok) {
                alert('Thank you. Your report has been submitted for admin review.');
              } else {
                const data = await res.json().catch(() => ({}));
                alert(data.error || 'Failed to submit report. Please try again.');
              }
            } catch {
              alert('An error occurred submitting the report. Please try again.');
            }
          }}
          onBlock={async (email) => {
            if (!email) return;
            if (!window.confirm("Are you sure you want to block this user? You will no longer receive inquiries from them.")) return;
            try {
              const blocker = shelterInfo?.email || '';
              if (blocker) {
                await fetch('/api/petsitting/block', {
                  method: 'POST',
                  headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
                  body: JSON.stringify({
                    blockerEmail: blocker,
                    blockedEmail: email
                  })
                });
              }
              if (typeof window !== 'undefined') {
                try {
                  const currentBlocked = JSON.parse(localStorage.getItem('lumo_blocked_emails') || '[]');
                  if (!currentBlocked.includes(email.toLowerCase().trim())) {
                    currentBlocked.push(email.toLowerCase().trim());
                    localStorage.setItem('lumo_blocked_emails', JSON.stringify(currentBlocked));
                  }
                } catch {}
              }
              alert('User blocked successfully.');
              setChatOpen(false);
              setActiveChatInquiry(null);
            } catch {
              alert('Failed to block user. Please try again.');
            }
          }}
          petDetails={activeChatInquiry.pets || activeChatInquiry.adoption_pets || pets.find(p => p.id === activeChatInquiry.pet_id)}
          chatType="adoption"
          shelterId={shelterInfo?.id}
        />
      )}
    </div>
  );
}

export default function ShelterDashboardPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-xs text-[#8B5E3C] font-bold">Loading Shelter Dashboard…</div>}>
      <ShelterDashboardContent />
    </Suspense>
  );
}
