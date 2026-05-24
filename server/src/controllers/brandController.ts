import * as BrandModel from "../models/Brand.js";
import type { Request, Response } from "express";
import { validationResult } from "express-validator";

const Brand = BrandModel as any;

export const getBrand = async (req: Request, res: Response) => {
  try {
    const { tenant_id } = req.params;
    
    let brand = await Brand.findOne({ tenant_id });
    
    // If brand not found, return default configuration
    if (!brand) {
      return res.json({
        success: true,
        brand: {
          tenant_id: "default",
          brandName: "AiVis",
          branding: {
            logoUrl: null,
            primaryColor: "#4F46E5",
            secondaryColor: "#06B6D4"
          },
          tier: 1
        }
      });
    }
    
    res.json({
      success: true,
      brand
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const createBrand = async (req: Request, res: Response) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: errors.array()[0].msg,
        statusCode: 400
      });
    }

    const brand = await Brand.create(req.body);
    
    res.status(201).json({
      success: true,
      data: brand
    });
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? (error as { code?: unknown }).code : undefined;
    if (code === 11000) {
      return res.status(400).json({
        success: false,
        error: "Brand with this tenant_id already exists",
        statusCode: 400
      });
    }
    
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const updateBrand = async (req: Request, res: Response) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: errors.array()[0].msg,
        statusCode: 400
      });
    }

    const { tenant_id } = req.params;
    
    const brand = await Brand.findOneAndUpdate(
      { tenant_id },
      { $set: req.body },
      { new: true, runValidators: true }
    );
    
    if (!brand) {
      return res.status(404).json({
        success: false,
        error: "Brand not found",
        statusCode: 404
      });
    }
    
    res.json({
      success: true,
      data: brand
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const deleteBrand = async (req: Request, res: Response) => {
  try {
    const { tenant_id } = req.params;
    
    const brand = await Brand.findOneAndDelete({ tenant_id });
    
    if (!brand) {
      return res.status(404).json({
        success: false,
        error: "Brand not found",
        statusCode: 404
      });
    }
    
    res.json({
      success: true,
      message: "Brand deleted successfully"
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const getAllBrands = async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    
    const limitValue = Number.parseInt(String(limit), 10) || 10;
    const pageValue = Number.parseInt(String(page), 10) || 1;

    const brands = await Brand.find()
      .limit(limitValue)
      .skip((pageValue - 1) * limitValue)
      .sort({ createdAt: -1 });
    
    const count = await Brand.countDocuments();
    
    res.json({
      success: true,
      data: {
        brands,
        totalPages: Math.ceil(count / limitValue),
        currentPage: pageValue,
        total: count
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};
