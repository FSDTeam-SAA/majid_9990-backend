export interface IOCRResult {
      rawText: string;
      imeiNumbers: string[];
      confidence: 'high' | 'medium' | 'low';
      processingTime: number;
}

export interface IOCRResponse {
      success: boolean;
      data: IOCRResult;
      message?: string;
}

export interface INIDResult {
      nidNumber: string | null;
      fullName?: string | null;
      expiryDate?: string | null;
      documentType?: 'driving_licence' | 'passport' | 'national_id' | null;
      unreadableFields?: string[];
      isValid: boolean;
      message: string;
      processingTime: number;
}
