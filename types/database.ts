export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admins: {
        Row: {
          added_by: string | null
          created_at: string
          email: string
          is_owner: boolean
          note: string | null
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          email: string
          is_owner?: boolean
          note?: string | null
        }
        Update: {
          added_by?: string | null
          created_at?: string
          email?: string
          is_owner?: boolean
          note?: string | null
        }
        Relationships: []
      }
      clipart_categories: {
        Row: {
          created_at: string | null
          icon: string | null
          id: string
          is_active: boolean | null
          is_design: boolean
          name: string
          print_method_key: string | null
          sort_order: number | null
        }
        Insert: {
          created_at?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean | null
          is_design?: boolean
          name: string
          print_method_key?: string | null
          sort_order?: number | null
        }
        Update: {
          created_at?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean | null
          is_design?: boolean
          name?: string
          print_method_key?: string | null
          sort_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "clipart_categories_print_method_key_fkey"
            columns: ["print_method_key"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
        ]
      }
      clipart_items: {
        Row: {
          category_id: string | null
          category_ids: string[]
          created_at: string | null
          decal_number: number | null
          file_type: string | null
          file_url: string
          id: string
          is_active: boolean | null
          is_light: boolean
          name: string
          print_method_key: string | null
          sort_order: number | null
          supported_methods: string[]
          tags: string[] | null
        }
        Insert: {
          category_id?: string | null
          category_ids?: string[]
          created_at?: string | null
          decal_number?: number | null
          file_type?: string | null
          file_url: string
          id?: string
          is_active?: boolean | null
          is_light?: boolean
          name: string
          print_method_key?: string | null
          sort_order?: number | null
          supported_methods?: string[]
          tags?: string[] | null
        }
        Update: {
          category_id?: string | null
          category_ids?: string[]
          created_at?: string | null
          decal_number?: number | null
          file_type?: string | null
          file_url?: string
          id?: string
          is_active?: boolean | null
          is_light?: boolean
          name?: string
          print_method_key?: string | null
          sort_order?: number | null
          supported_methods?: string[]
          tags?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "clipart_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "clipart_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clipart_items_print_method_key_fkey"
            columns: ["print_method_key"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
        ]
      }
      customer_uploads: {
        Row: {
          cloudinary_public_id: string | null
          cloudinary_url: string
          created_at: string
          file_name: string
          file_type: string | null
          height: number | null
          id: string
          original_format: string | null
          original_url: string | null
          session_id: string | null
          shopify_customer_id: string | null
          source: string | null
          width: number | null
        }
        Insert: {
          cloudinary_public_id?: string | null
          cloudinary_url: string
          created_at?: string
          file_name: string
          file_type?: string | null
          height?: number | null
          id?: string
          original_format?: string | null
          original_url?: string | null
          session_id?: string | null
          shopify_customer_id?: string | null
          source?: string | null
          width?: number | null
        }
        Update: {
          cloudinary_public_id?: string | null
          cloudinary_url?: string
          created_at?: string
          file_name?: string
          file_type?: string | null
          height?: number | null
          id?: string
          original_format?: string | null
          original_url?: string | null
          session_id?: string | null
          shopify_customer_id?: string | null
          source?: string | null
          width?: number | null
        }
        Relationships: []
      }
      design_orders: {
        Row: {
          available_sizes: string[] | null
          billing_address: Json | null
          cancel_reason: string | null
          cancelled_at: string | null
          canvas_json_back: string | null
          canvas_json_front: string | null
          canvas_png_back: string | null
          canvas_png_front: string | null
          canvas_svg_back: string | null
          canvas_svg_front: string | null
          created_at: string | null
          customer_email: string | null
          customer_name: string | null
          customer_phone: string | null
          decals_used: Json | null
          design_acknowledged_at: string | null
          designed_quantities: Json | null
          designed_roster: Json | null
          desired_by: string | null
          fulfilled_at: string | null
          fulfillment_status: string | null
          fulfillment_tracking: Json | null
          id: string
          notes: string | null
          price_per_item: number | null
          print_area_back: Json | null
          print_area_back_id: string | null
          print_area_front: Json | null
          print_area_front_id: string | null
          print_charge: number | null
          print_charge_back: number | null
          print_charge_front: number | null
          print_method: string | null
          product_title: string | null
          quantities: Json | null
          roster: Json | null
          selected_color: string | null
          selected_color_hex: string | null
          shipping_address: Json | null
          shipping_lines: Json | null
          shopify_cart_url: string | null
          shopify_order_id: string | null
          shopify_order_number: string | null
          shopify_product_id: string | null
          shopify_variant_id: string | null
          sides_designed: number | null
          status: string | null
          template_id: string | null
          total_price: number | null
          total_qty: number | null
          unit_price: number | null
          uploaded_files: Json | null
          zones: Json | null
        }
        Insert: {
          available_sizes?: string[] | null
          billing_address?: Json | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          canvas_json_back?: string | null
          canvas_json_front?: string | null
          canvas_png_back?: string | null
          canvas_png_front?: string | null
          canvas_svg_back?: string | null
          canvas_svg_front?: string | null
          created_at?: string | null
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          decals_used?: Json | null
          design_acknowledged_at?: string | null
          designed_quantities?: Json | null
          designed_roster?: Json | null
          desired_by?: string | null
          fulfilled_at?: string | null
          fulfillment_status?: string | null
          fulfillment_tracking?: Json | null
          id?: string
          notes?: string | null
          price_per_item?: number | null
          print_area_back?: Json | null
          print_area_back_id?: string | null
          print_area_front?: Json | null
          print_area_front_id?: string | null
          print_charge?: number | null
          print_charge_back?: number | null
          print_charge_front?: number | null
          print_method?: string | null
          product_title?: string | null
          quantities?: Json | null
          roster?: Json | null
          selected_color?: string | null
          selected_color_hex?: string | null
          shipping_address?: Json | null
          shipping_lines?: Json | null
          shopify_cart_url?: string | null
          shopify_order_id?: string | null
          shopify_order_number?: string | null
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          sides_designed?: number | null
          status?: string | null
          template_id?: string | null
          total_price?: number | null
          total_qty?: number | null
          unit_price?: number | null
          uploaded_files?: Json | null
          zones?: Json | null
        }
        Update: {
          available_sizes?: string[] | null
          billing_address?: Json | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          canvas_json_back?: string | null
          canvas_json_front?: string | null
          canvas_png_back?: string | null
          canvas_png_front?: string | null
          canvas_svg_back?: string | null
          canvas_svg_front?: string | null
          created_at?: string | null
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          decals_used?: Json | null
          design_acknowledged_at?: string | null
          designed_quantities?: Json | null
          designed_roster?: Json | null
          desired_by?: string | null
          fulfilled_at?: string | null
          fulfillment_status?: string | null
          fulfillment_tracking?: Json | null
          id?: string
          notes?: string | null
          price_per_item?: number | null
          print_area_back?: Json | null
          print_area_back_id?: string | null
          print_area_front?: Json | null
          print_area_front_id?: string | null
          print_charge?: number | null
          print_charge_back?: number | null
          print_charge_front?: number | null
          print_method?: string | null
          product_title?: string | null
          quantities?: Json | null
          roster?: Json | null
          selected_color?: string | null
          selected_color_hex?: string | null
          shipping_address?: Json | null
          shipping_lines?: Json | null
          shopify_cart_url?: string | null
          shopify_order_id?: string | null
          shopify_order_number?: string | null
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          sides_designed?: number | null
          status?: string | null
          template_id?: string | null
          total_price?: number | null
          total_qty?: number | null
          unit_price?: number | null
          uploaded_files?: Json | null
          zones?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "design_orders_print_area_back_id_fkey"
            columns: ["print_area_back_id"]
            isOneToOne: false
            referencedRelation: "product_template_print_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "design_orders_print_area_front_id_fkey"
            columns: ["print_area_front_id"]
            isOneToOne: false
            referencedRelation: "product_template_print_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "design_orders_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "product_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      designer_colors: {
        Row: {
          hex: string
          id: string
          is_active: boolean | null
          label: string
          print_method_key: string | null
          sort_order: number | null
        }
        Insert: {
          hex: string
          id?: string
          is_active?: boolean | null
          label: string
          print_method_key?: string | null
          sort_order?: number | null
        }
        Update: {
          hex?: string
          id?: string
          is_active?: boolean | null
          label?: string
          print_method_key?: string | null
          sort_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "designer_colors_print_method_key_fkey"
            columns: ["print_method_key"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
        ]
      }
      designer_fonts: {
        Row: {
          category: string | null
          file_url: string | null
          google_font: string | null
          id: string
          is_active: boolean | null
          label: string
          print_method_key: string | null
          sort_order: number | null
          value: string
        }
        Insert: {
          category?: string | null
          file_url?: string | null
          google_font?: string | null
          id?: string
          is_active?: boolean | null
          label: string
          print_method_key?: string | null
          sort_order?: number | null
          value: string
        }
        Update: {
          category?: string | null
          file_url?: string | null
          google_font?: string | null
          id?: string
          is_active?: boolean | null
          label?: string
          print_method_key?: string | null
          sort_order?: number | null
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "designer_fonts_print_method_key_fkey"
            columns: ["print_method_key"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
        ]
      }
      designer_pricing: {
        Row: {
          created_at: string | null
          id: string
          is_active: boolean
          label: string
          price_add: number
          print_method_key: string
          shopify_variant_id: string | null
          sides: number | null
          updated_at: string | null
          zone: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_active?: boolean
          label?: string
          price_add?: number
          print_method_key: string
          shopify_variant_id?: string | null
          sides?: number | null
          updated_at?: string | null
          zone?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_active?: boolean
          label?: string
          price_add?: number
          print_method_key?: string
          shopify_variant_id?: string | null
          sides?: number | null
          updated_at?: string | null
          zone?: string | null
        }
        Relationships: []
      }
      designer_print_methods: {
        Row: {
          id: string
          key: string
          label: string
          sort_order: number | null
        }
        Insert: {
          id?: string
          key: string
          label: string
          sort_order?: number | null
        }
        Update: {
          id?: string
          key?: string
          label?: string
          sort_order?: number | null
        }
        Relationships: []
      }
      designs: {
        Row: {
          canvas_json: Json | null
          created_at: string | null
          id: string
          preview_url: string | null
          shopify_product_id: string | null
          shopify_variant_id: string | null
          title: string | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          canvas_json?: Json | null
          created_at?: string | null
          id?: string
          preview_url?: string | null
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          canvas_json?: Json | null
          created_at?: string | null
          id?: string
          preview_url?: string | null
          shopify_product_id?: string | null
          shopify_variant_id?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "designs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          created_at: string | null
          design_id: string | null
          garment_color: string | null
          garment_type: string | null
          id: string
          quantities: Json | null
          shopify_cart_id: string | null
          shopify_order_id: string | null
          status: string | null
          total_price: number | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          design_id?: string | null
          garment_color?: string | null
          garment_type?: string | null
          id?: string
          quantities?: Json | null
          shopify_cart_id?: string | null
          shopify_order_id?: string | null
          status?: string | null
          total_price?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          design_id?: string | null
          garment_color?: string | null
          garment_type?: string | null
          id?: string
          quantities?: Json | null
          shopify_cart_id?: string | null
          shopify_order_id?: string | null
          status?: string | null
          total_price?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_design_id_fkey"
            columns: ["design_id"]
            isOneToOne: false
            referencedRelation: "designs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pet_photo_uploads: {
        Row: {
          bytes: number | null
          created_at: string
          id: string
          mime_type: string | null
          notes: string | null
          original_name: string | null
          product_handle: string | null
          public_url: string
          shopify_order_name: string | null
          storage_path: string
          variant_title: string | null
        }
        Insert: {
          bytes?: number | null
          created_at?: string
          id?: string
          mime_type?: string | null
          notes?: string | null
          original_name?: string | null
          product_handle?: string | null
          public_url: string
          shopify_order_name?: string | null
          storage_path: string
          variant_title?: string | null
        }
        Update: {
          bytes?: number | null
          created_at?: string
          id?: string
          mime_type?: string | null
          notes?: string | null
          original_name?: string | null
          product_handle?: string | null
          public_url?: string
          shopify_order_name?: string | null
          storage_path?: string
          variant_title?: string | null
        }
        Relationships: []
      }
      product_template_colors: {
        Row: {
          color_name: string
          created_at: string
          hex: string
          id: string
          sort_order: number
          swatch_image_url: string | null
          template_id: string
        }
        Insert: {
          color_name: string
          created_at?: string
          hex: string
          id?: string
          sort_order?: number
          swatch_image_url?: string | null
          template_id: string
        }
        Update: {
          color_name?: string
          created_at?: string
          hex?: string
          id?: string
          sort_order?: number
          swatch_image_url?: string | null
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_template_colors_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "product_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      product_template_mockups: {
        Row: {
          color_name: string
          created_at: string
          id: string
          image_url: string
          natural_h: number | null
          natural_w: number | null
          overlay_natural_h: number | null
          overlay_natural_w: number | null
          overlay_url: string | null
          sort_order: number
          source: string
          template_id: string
          zone: string
        }
        Insert: {
          color_name: string
          created_at?: string
          id?: string
          image_url: string
          natural_h?: number | null
          natural_w?: number | null
          overlay_natural_h?: number | null
          overlay_natural_w?: number | null
          overlay_url?: string | null
          sort_order?: number
          source?: string
          template_id: string
          zone: string
        }
        Update: {
          color_name?: string
          created_at?: string
          id?: string
          image_url?: string
          natural_h?: number | null
          natural_w?: number | null
          overlay_natural_h?: number | null
          overlay_natural_w?: number | null
          overlay_url?: string | null
          sort_order?: number
          source?: string
          template_id?: string
          zone?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_template_mockups_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "product_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      product_template_print_areas: {
        Row: {
          curve_degrees: number | null
          curve_path: Json | null
          height_in: number
          height_px: number
          id: string
          name: string
          preset_label: string | null
          mockup_natural_h: number | null
          mockup_natural_w: number | null
          print_method: string
          side: string
          sort_order: number
          template_id: string
          width_in: number
          width_px: number
          x_px: number
          y_px: number
        }
        Insert: {
          curve_degrees?: number | null
          curve_path?: Json | null
          height_in: number
          height_px: number
          id?: string
          name: string
          preset_label?: string | null
          mockup_natural_h?: number | null
          mockup_natural_w?: number | null
          print_method: string
          side: string
          sort_order?: number
          template_id: string
          width_in: number
          width_px: number
          x_px: number
          y_px: number
        }
        Update: {
          curve_degrees?: number | null
          curve_path?: Json | null
          height_in?: number
          height_px?: number
          id?: string
          name?: string
          preset_label?: string | null
          mockup_natural_h?: number | null
          mockup_natural_w?: number | null
          print_method?: string
          side?: string
          sort_order?: number
          template_id?: string
          width_in?: number
          width_px?: number
          x_px?: number
          y_px?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_template_print_areas_print_method_fkey"
            columns: ["print_method"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "product_template_print_areas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "product_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      product_templates: {
        Row: {
          created_at: string
          category: string | null
          default_print_method: string
          id: string
          is_active: boolean
          name: string
          shopify_product_id: string
          sort_order: number
          style_number: string | null
          supported_print_methods: string[]
          supports_names_numbers: boolean
          updated_at: string
          volume_tiers: Json | null
          volume_tiers_embroidery: Json | null
        }
        Insert: {
          created_at?: string
          category?: string | null
          default_print_method: string
          id?: string
          is_active?: boolean
          name: string
          shopify_product_id: string
          sort_order?: number
          style_number?: string | null
          supported_print_methods: string[]
          supports_names_numbers?: boolean
          updated_at?: string
          volume_tiers?: Json | null
          volume_tiers_embroidery?: Json | null
        }
        Update: {
          created_at?: string
          category?: string | null
          default_print_method?: string
          id?: string
          is_active?: boolean
          name?: string
          shopify_product_id?: string
          sort_order?: number
          style_number?: string | null
          supported_print_methods?: string[]
          supports_names_numbers?: boolean
          updated_at?: string
          volume_tiers?: Json | null
          volume_tiers_embroidery?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "product_templates_default_print_method_fkey"
            columns: ["default_print_method"]
            isOneToOne: false
            referencedRelation: "designer_print_methods"
            referencedColumns: ["key"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string | null
          email: string | null
          full_name: string | null
          id: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: []
      }
      saved_designs: {
        Row: {
          created_at: string
          design_order_id: string
          id: string
          name: string | null
          session_id: string | null
          shopify_customer_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          design_order_id: string
          id?: string
          name?: string | null
          session_id?: string | null
          shopify_customer_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          design_order_id?: string
          id?: string
          name?: string | null
          session_id?: string | null
          shopify_customer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_designs_design_order_id_fkey"
            columns: ["design_order_id"]
            isOneToOne: false
            referencedRelation: "design_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      ui_strings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      is_admin: { Args: never; Returns: boolean }
      is_admin_owner: { Args: never; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
